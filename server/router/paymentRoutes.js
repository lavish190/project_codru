require("dotenv").config();
const express = require("express");
const router = express.Router();

const User = require("../models/userSchema");
const Order = require("../models/orderSchema");
const Admission = require("../models/Admission"); 
const HomeschoolPlan = require("../models/HomeschoolPlan"); // 🚨 Added Plan Database
const authenticate = require("../middleware/authenticate");
const { requireAdmin } = require("../middleware/requireRole");
const sendAutoNotification = require("../utils/notify"); 
const { DEFAULT_BASE_YEARLY_FEE, DEFAULT_MAX_SCHOLARSHIP, clampScholarship, yearlyFeeForDuration } = require("../config/pricing");

const {
  StandardCheckoutClient,
  Env,
  StandardCheckoutPayRequest
} = require("phonepe-pg-sdk-node");

const phonepeClient = StandardCheckoutClient.getInstance(
  process.env.PHONEPE_CLIENT_ID,
  process.env.PHONEPE_CLIENT_SECRET,
  Number(process.env.PHONEPE_CLIENT_VERSION),
  process.env.PHONEPE_ENV === 'PROD' ? Env.PRODUCTION : Env.SANDBOX
);

// ==========================
// SHARED: apply PhonePe's verified order state (status page, webhook and re-check job)
// ==========================
const PENDING_ORDER_RECHECK_AFTER_MS = 5 * 60 * 1000; // give the parent time to pay first
const PENDING_ORDER_EXPIRE_AFTER_MS = 24 * 60 * 60 * 1000; // PhonePe checkout links don't live this long
// Orders that may still turn into a payment (CANCELLED = replaced by a newer "Pay" click)
const OPEN_ORDER_STATES = ["PENDING", "CANCELLED", "EXPIRED"];

const paymentFieldsFrom = (statusResponse) => {
  const dataObj = { ...(statusResponse || {}), ...(statusResponse?.data || {}) };
  const pDetails = dataObj.paymentDetails && dataObj.paymentDetails.length > 0 ? dataObj.paymentDetails[0] : {};
  const splitInst = pDetails.splitInstruments && pDetails.splitInstruments.length > 0 ? pDetails.splitInstruments[0] : {};
  const rail = splitInst.rail || {};
  const instrument = splitInst.instrument || dataObj.paymentInstrument || {};
  const transactionId = pDetails.transactionId || dataObj.transactionId || "N/A";
  let utr = rail.utr || rail.bankTransactionId || instrument.utr || instrument.bankTransactionId || transactionId;
  if (utr === "<utr>") utr = transactionId;
  return {
    phonepeOrderId: dataObj.orderId || "N/A",
    phonepeTransactionId: transactionId,
    paymentMode: pDetails.paymentMode || instrument.type || "UNKNOWN",
    paymentInstrumentType: rail.type || instrument.type || "UNKNOWN",
    vpa: rail.vpa && rail.vpa !== "<vpa>" ? rail.vpa : "N/A",
    accountType: instrument.accountType || "N/A",
    ifsc: instrument.ifsc || "N/A",
    bankReference: utr,
  };
};

// Returns the order after applying the state. Only one caller can move an order out of
// PENDING (atomic claim), so the admission is advanced and the counselor notified once.
const applyOrderState = async (orderId, statusResponse, app, source = "status") => {
  const state = statusResponse?.state;
  if (state === "COMPLETED") {
    // Money taken is the truth: a CANCELLED/EXPIRED order (replaced by a newer click)
    // that the parent still paid in an old tab is recorded too.
    const order = await Order.findOneAndUpdate(
      { orderId, status: { $in: OPEN_ORDER_STATES } },
      { $set: { status: "SUCCESS", ...paymentFieldsFrom(statusResponse) } },
      { returnDocument: "after" }
    );
    if (!order) return Order.findOne({ orderId }); // someone else already finished it

    // Advance to Stage 4. The refund window is the first 5 class days, so it is set when
    // the counselor builds the class schedule, not from the payment date (PAY3).
    const updatedAdmission = await Admission.findOneAndUpdate(
      { parent: order.userId, admissionStage: 3 },
      {
        $set: {
          admissionStage: 4,
          "stage3_Recommendation.feePaid": true,
          "stage3_Recommendation.transactionRef": order.orderId,
          "stage3_Recommendation.approvedByParent": true,
          "stage3_Recommendation.completedAt": new Date(),
          "stage4_ClassesBegin.status": "pending",
        },
        $unset: { "stage4_ClassesBegin.refundWindowEndsAt": "" },
      },
      { returnDocument: "after" }
    );

    if (!updatedAdmission) {
      // Already enrolled: this is a second payment (e.g. two tabs). Tell the team to refund it.
      const existing = await Admission.findOne({ parent: order.userId }).select("assignedCounselor stage3_Recommendation.transactionRef");
      console.warn(`Extra payment ${order.orderId} for user ${order.userId} (enrolled with ${existing?.stage3_Recommendation?.transactionRef || "none"})`);
      if (existing?.assignedCounselor && app && app.get("io")) {
        await sendAutoNotification(
          app, existing.assignedCounselor,
          `⚠️ Extra payment of ₹${order.amount} received from ${order.studentName} (order ${order.orderId}). They were already enrolled, so this one needs a refund.`,
          "admissions-desk", "System"
        ).catch((e) => console.error("Payment notification failed:", e.message));
      }
      return order;
    }

    if (updatedAdmission.assignedCounselor && app && app.get("io")) {
      const via = source === "status" ? "" : ` (${source === "webhook" ? "background sync" : "auto re-check"})`;
      await sendAutoNotification(
        app, updatedAdmission.assignedCounselor,
        `🎉 Payment Received${via}! ${order.studentName} has enrolled and entered Stage 4.`,
        "admissions-desk", "System"
      ).catch((e) => console.error("Payment notification failed:", e.message));
    }
    return order;
  }
  if (state === "FAILED") {
    return Order.findOneAndUpdate({ orderId, status: { $in: OPEN_ORDER_STATES } }, { $set: { status: "FAILED" } }, { returnDocument: "after" })
      .then((o) => o || Order.findOne({ orderId }));
  }
  return Order.findOne({ orderId });
};

// Ask PhonePe about this user's (or everyone's) open orders. Old ones PhonePe still calls
// pending are closed as EXPIRED so they don't stay PENDING forever.
const recheckPendingOrders = async ({ userId = null, app = null, minAgeMs = PENDING_ORDER_RECHECK_AFTER_MS, limit = 50 } = {}) => {
  // PENDING orders, plus replaced (CANCELLED) ones from the last day in case an old tab was paid
  const query = {
    createdAt: { $lte: new Date(Date.now() - minAgeMs) },
    $or: [
      { status: "PENDING" },
      { status: "CANCELLED", createdAt: { $gte: new Date(Date.now() - PENDING_ORDER_EXPIRE_AFTER_MS) } },
    ],
  };
  if (userId) query.userId = userId;
  const orders = await Order.find(query).sort({ createdAt: 1 }).limit(limit);
  let completed = 0;
  for (const order of orders) {
    try {
      const statusResponse = await phonepeClient.getOrderStatus(order.orderId);
      const updated = await applyOrderState(order.orderId, statusResponse, app, "recheck");
      if (updated?.status === "SUCCESS") completed++;
      else if (updated?.status === "PENDING" && Date.now() - new Date(order.createdAt).getTime() > PENDING_ORDER_EXPIRE_AFTER_MS) {
        await Order.updateOne({ _id: order._id, status: "PENDING" }, { $set: { status: "EXPIRED" } });
      }
    } catch (err) {
      // PhonePe doesn't know an order that never reached checkout; close it after a day
      if (Date.now() - new Date(order.createdAt).getTime() > PENDING_ORDER_EXPIRE_AFTER_MS) {
        await Order.updateOne({ _id: order._id, status: "PENDING" }, { $set: { status: "EXPIRED" } });
      }
      console.error(`Order re-check failed for ${order.orderId}:`, err.message || err);
    }
  }
  return { checked: orders.length, completed };
};

// ==========================
// 1. GET ACTIVE PLAN (For React UI Calculation)
// ==========================
router.get("/active-plan", async (req, res) => {
  try {
    let plan = await HomeschoolPlan.findOne({ isActive: true });
    
    // Auto-seed the database if this is the first time running it
    if (!plan) {
      plan = await HomeschoolPlan.create({ 
        planName: "Complete Homeschooling Program", 
        baseYearlyFee: DEFAULT_BASE_YEARLY_FEE 
      });
    }
    
    res.status(200).json({ success: true, plan });
  } catch (error) {
    console.error("Fetch Plan Error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch active plan" });
  }
});

// ==========================
// 2. CREATE PAYMENT ORDER (Dynamic DB Pricing)
// ==========================
router.post("/create-order", authenticate, async (req, res) => {
  try {
    const { billingCycle } = req.body; 
    
    const admission = await Admission.findOne({ parent: req.user._id });
    if (admission && admission.admissionStage > 3) {
      return res.status(409).json({ success: false, alreadyPaid: true, message: "Your payment has already been received." });
    }
    if (!admission || admission.admissionStage !== 3) {
      return res.status(400).json({ success: false, message: "Invalid admission stage." });
    }

    // 🚨 Fetch Live Price from Database
    const planConfig = await HomeschoolPlan.findOne({ isActive: true });
    const PLAN_BASE_YEARLY_FEE = planConfig ? planConfig.baseYearlyFee : DEFAULT_BASE_YEARLY_FEE;
    // Price for the hours/day the counselor recommended (base fee is for 3 hrs/day)
    const BASE_YEARLY_FEE = yearlyFeeForDuration(PLAN_BASE_YEARLY_FEE, admission.stage3_Recommendation?.classDuration);
    const maxScholarship = planConfig?.maxScholarshipAllowed ?? DEFAULT_MAX_SCHOLARSHIP;

    const scholarship = clampScholarship(admission.stage3_Recommendation.scholarshipPercent, maxScholarship);
    const finalMonthlyFee = Math.round((BASE_YEARLY_FEE * (1 - scholarship / 100)) / 12);
    
    let finalAmountToCharge = 0;
    let planIdString = "";

    if (billingCycle === "monthly") {
      finalAmountToCharge = finalMonthlyFee;
      planIdString = "ADMISSION_MONTHLY";
    } else {
      finalAmountToCharge = finalMonthlyFee * 10; 
      planIdString = "ADMISSION_YEARLY";
    }

    // PAY3: don't pile up a new PENDING order on every click. First ask PhonePe about this
    // parent's open orders (any age): one may already be paid, e.g. in another tab.
    await recheckPendingOrders({ userId: req.user._id, app: req.app, minAgeMs: 0, limit: 10 });
    const freshAdmission = await Admission.findOne({ parent: req.user._id }).select("admissionStage");
    if (freshAdmission?.admissionStage !== 3) {
      return res.status(409).json({ success: false, alreadyPaid: true, message: "Your payment has already been received." });
    }
    // Older open orders for this parent are replaced by the new one
    await Order.updateMany({ userId: req.user._id, status: "PENDING" }, { $set: { status: "CANCELLED" } });

    const merchantOrderId = "ORDER_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6).toUpperCase();

    const newOrder = new Order({
      orderId: merchantOrderId,
      userId: req.user._id, 
      planId: planIdString,
      amount: finalAmountToCharge,
      studentName: req.user.name, 
      email: req.user.email,             
      phone: req.user.phone,             
      whatsapp: req.user.phone,       
      status: "PENDING"
    });
    await newOrder.save();

    const payRequest = StandardCheckoutPayRequest.builder()
      .merchantOrderId(merchantOrderId)
      .amount(finalAmountToCharge * 100) 
      .redirectUrl(`${process.env.FRONTEND_URL}/payment-status?id=${merchantOrderId}`)
      .message(`Enrollment: ${planIdString}`)
      .build();

    const response = await phonepeClient.pay(payRequest);

    res.status(200).json({
      success: true,
      redirectUrl: response.redirectUrl,
      orderId: merchantOrderId
    });

  } catch (error) {
    console.error("Payment Initialization Error:", error);
    res.status(500).json({ success: false, message: "Payment Initialization Failed" });
  }
});

// ==========================
// 3. CHECK STATUS & ADVANCE PIPELINE
// ==========================
router.get("/status/:orderId", authenticate, async (req, res) => {
  try {
    const { orderId } = req.params;

    // 🔒 Only the parent who placed the order (or an admin) can see it:
    // the order holds their name, email and phone, and order IDs are guessable.
    const order = await Order.findOne({ orderId: orderId });
    if (!order || (String(order.userId) !== String(req.user._id) && !req.user.isAdmin)) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const statusResponse = await phonepeClient.getOrderStatus(orderId);
    const updatedOrder = OPEN_ORDER_STATES.includes(order.status)
      ? await applyOrderState(orderId, statusResponse, req.app, "status")
      : order;

    res.json({ success: true, state: statusResponse.state || updatedOrder.status, order: updatedOrder });
  } catch (error) {
    console.error("Status Check Error:", error);
    res.status(500).json({ success: false, message: "Status Check Failed" });
  }
});

// ==========================
// 4. WEBHOOK (Bulletproof Background Fallback)
// ==========================
router.post("/webhook", async (req, res) => {
  try {
    const payloadBase64 = req.body.response; 
    let payload;

    if (payloadBase64) {
        const decodedPayload = Buffer.from(payloadBase64, 'base64').toString('utf-8');
        payload = JSON.parse(decodedPayload).data || JSON.parse(decodedPayload).payload;
    } else {
        payload = req.body.payload || req.body;
    }

    if (!payload || !payload.merchantOrderId) return res.status(400).send("Invalid Payload");

    const order = await Order.findOne({ orderId: payload.merchantOrderId });

    if (order && OPEN_ORDER_STATES.includes(order.status)) {
      // 🔒 Never trust the webhook body: anyone can POST here. Confirm the
      // order's real state with PhonePe before marking it paid.
      const verified = await phonepeClient.getOrderStatus(order.orderId);
      await applyOrderState(order.orderId, verified, req.app, "webhook");
    }

    res.status(200).send("OK");
  } catch (error) {
    console.error("Webhook Error:", error);
    res.status(500).send("Webhook Processing Error");
  }
});

// ==========================
// 5. GET ALL PAYMENTS (Admin Dashboard)
// ==========================
router.get("/all-payments", authenticate, requireAdmin, async (req, res) => {
  try {
    const payments = await Order.find().sort({ createdAt: -1 }).populate('userId', 'name email');
    res.status(200).json({ success: true, payments });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to fetch payments" });
  }
});

module.exports = router;
module.exports.recheckPendingOrders = recheckPendingOrders;