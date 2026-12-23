const bcrypt = require("bcrypt");
const express = require("express");
const bodyParser = require("body-parser");
const cookieParser = require("cookie-parser");
const router = express.Router();
const dotenv = require("dotenv");
// dotenv.config({ path: "./config.env" });
dotenv.config();

const jwt = require("jsonwebtoken");
router.use(express.json());
router.use(bodyParser.json());
router.use(express.urlencoded({ extended: true }));
router.use(cookieParser());
const User = require("../models/userSchema");
const Counselor = require("../models/counselorSchema"); 
const OTP = require("../models/otpSchema");
const { generateOtp, checkOtp, emailVerifiedKey } = require("../utils/otp");
const SELF_SELECTABLE_ROLES = ["Student", "Parent", "Teacher", "User"];
// Fields safe to show other people
const PUBLIC_USER_CARD_FIELDS = "_id name username photo role";
const PUBLIC_PROFILE_FIELDS = "_id name username photo role isVerifiedStaff qualifications followers following posts createdAt";
const Syllabus = require("../models/syllabusSchema");
const { isVerifiedTeacher } = require("../middleware/requireRole");
const authenticate = require("../middleware/authenticate");
const optionalAuth = require("../middleware/optionalAuth");
const { signLoginToken, signResetToken, verifyResetToken } = require("../utils/authTokens");
const loginLimiter = require("../utils/loginLimiter");
const { escapeRegex, searchText } = require("../utils/regex");
const { resetPasswordTemplate } = require("../utils/resetPasswordTemplate");
const otpTemplate = require("../utils/otpTemplate"); // Ensure this path is correct
const actionTemplate = require("../utils/actionTemplate"); // Ensure this path is correct
const sendAutoNotification = require("../utils/notify");
const welcomeTemplate = require("../utils/welcomeTemplate"); // For consistent welcome emails
const transporter = require('../utils/transporter'); // Adjust the path if needed
const Admission = require("../models/Admission");
const AuditLog = require("../models/auditLogSchema");
const { hiddenTestAccountIds } = require("../utils/testAccounts");

// ==========================================
// UPDATE SYLLABUS PROGRESS (Checkmark or Doubt)
// ==========================================
// 🚨 Ensure the route parameter matches your fetch URL (/:topicId)
router.put("/dashboard/syllabus/:itemId", authenticate, async (req, res) => {
  try {
    const { itemId } = req.params;
    const { status, hasDoubt, topicName, subject } = req.body;
    
    // Safely grab the user ID from your auth middleware
    const userId = req.userId || req.userID || req.user._id;

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: "User not found" });

    // 1. Check if the topic exists
    const existingIndex = user.syllabus.findIndex(
      (item) => (item.itemId && item.itemId.toString() === itemId) || (item._id && item._id.toString() === itemId)
    );

    let isNewDoubt = false; // We will use this to track if they just raised their hand!

    if (existingIndex > -1) {
      // 2. Update existing progress
      if (status !== undefined) user.syllabus[existingIndex].status = status;
      if (hasDoubt !== undefined) {
        // Check if they are turning the doubt ON (and it wasn't already on)
        if (hasDoubt === true && user.syllabus[existingIndex].hasDoubt !== true) {
          isNewDoubt = true;
        }
        user.syllabus[existingIndex].hasDoubt = hasDoubt;
      }
      user.syllabus[existingIndex].lastUpdated = Date.now();
    } else {
      // 3. First-time creation for this student
      if (hasDoubt === true) isNewDoubt = true; // If they create it with a doubt immediately
      
      user.syllabus.push({
        itemId: itemId.toString(),
        topicName: topicName, 
        subject: subject,    
        status: status || 'not_started',
        hasDoubt: hasDoubt || false,
        lastUpdated: Date.now()
      });
    }

    // 4. Force Mongoose to recognize the array changed
    user.markModified('syllabus');
    await user.save();
    
    // 5. 🚨 THE "RAISED HAND" AUTO-TRIGGER!
    // If the student just marked "hasDoubt" as true, AND they have a teacher...
    if (isNewDoubt && user.assignedTeacher) {
      const teacher = await User.findOne({ username: user.assignedTeacher });
      
      if (teacher) {
        // Fallback names just in case the frontend didn't send them
        const safeTopic = topicName || "a syllabus topic";
        const safeSubject = subject || "their course";
        const studentName = user.name || user.username;

        await sendAutoNotification(
          req.app,              // Socket.io instance
          teacher._id, 
          `🙋‍♂️ ${studentName} raised a doubt in ${safeSubject}: ${safeTopic}.`, 
          "syllabus", // Teleports the teacher straight to the syllabus tab!
          user.username
        );
      }
    }

    res.status(200).json({ message: "Progress saved!" });
  } catch (err) {
    console.error("Syllabus PUT Error:", err);
    res.status(500).json({ error: err.message });
  }
});
// 🚨 Make sure your Syllabus model is imported at the top of the file!
// const Syllabus = require("../models/syllabusSchema");

router.get("/dashboard/syllabus", authenticate, async (req, res) => {
  try {
    let targetUser = req.query.username 
      ? await User.findOne({ username: req.query.username }) 
      : req.user;

    if (!targetUser) return res.status(404).json({ error: "User not found" });

    const targetClass = targetUser.classSemester;

    if (!targetClass) {
      return res.status(200).json([]);
    }

    const syllabusDocs = await Syllabus.find({ classSemester: targetClass });

    if (!syllabusDocs || syllabusDocs.length === 0) return res.status(200).json([]);

    // 🚨 THIS WAS MISSING! This loop actually gathers the IDs to save your data!
    const validIds = new Set();
    syllabusDocs.forEach(syllabus => {
      if (!syllabus.subjects) return;
      syllabus.subjects.forEach(subject => {
        if (!subject.chapters) return;
        subject.chapters.forEach(chapter => {
          if (!chapter.topics) return;
          chapter.topics.forEach(topic => {
            if (topic._id) validIds.add(topic._id.toString());
            
            if (topic.subtopics) {
              topic.subtopics.forEach(sub => {
                if (sub._id) validIds.add(sub._id.toString());
                
                if (sub.subSubtopics) {
                  sub.subSubtopics.forEach(subSub => {
                    if (subSub._id) validIds.add(subSub._id.toString());
                  });
                }
              });
            }
          });
        });
      });
    });
    // 🚨 END OF MISSING SECTION
    
    // Clean database (This will now work perfectly because validIds is full of your Master Syllabus IDs!)
    const originalLength = (targetUser.syllabus || []).length;
    targetUser.syllabus = (targetUser.syllabus || []).filter(item => item.isCustom || validIds.has((item.itemId || item._id)?.toString()));
    
    if (targetUser.syllabus.length !== originalLength) {
        await targetUser.save();
    }

    const progressMap = new Map();
    targetUser.syllabus.forEach(item => progressMap.set((item.itemId || item._id).toString(), item));

    const flattenedTopics = [];
    
    syllabusDocs.forEach(syllabus => {
      if (!syllabus.subjects) return;
      syllabus.subjects.forEach(subject => {
        if (!subject.chapters) return;
        subject.chapters.forEach(chapter => {
          if (!chapter.topics) return;
          chapter.topics.forEach(topic => {
            
            const mergeProgress = (item, pathArray) => {
              if (!item || !item._id) return null;
              const progress = progressMap.get(item._id.toString());
              return {
                _id: item._id, 
                id: item._id,
                subject: subject.title || "General",
                topicName: [...pathArray, item.title].join(' > '), 
                path: pathArray,      
                leafName: item.title, 
                status: progress ? progress.status : 'not_started',
                hasDoubt: progress ? !!progress.hasDoubt : false,
                lastUpdated: progress ? progress.lastUpdated : null
              };
            };

            if (topic.subtopics && topic.subtopics.length > 0) {
              topic.subtopics.forEach(sub => {
                if (sub.subSubtopics && sub.subSubtopics.length > 0) {
                  sub.subSubtopics.forEach(subSub => {
                    const merged = mergeProgress(subSub, [chapter.title, topic.title, sub.title]);
                    if (merged) flattenedTopics.push(merged);
                  });
                } else {
                  const merged = mergeProgress(sub, [chapter.title, topic.title]);
                  if (merged) flattenedTopics.push(merged);
                }
              });
            } else {
              const merged = mergeProgress(topic, [chapter.title]);
              if (merged) flattenedTopics.push(merged);
            }
          });
        });
      });
    });

    // 🚨 Add this right before sending the response in GET /dashboard/syllabus!
    targetUser.syllabus.forEach(item => {
      if (item.isCustom && !item.isHidden) {
        const pathArray = item.topicName ? item.topicName.split(' > ') : [];
        const leafName = pathArray.length > 0 ? pathArray.pop() : item.topicName;
        
        flattenedTopics.push({
          _id: item._id || item.itemId, 
          id: item._id || item.itemId,
          subject: item.subject || "General",
          topicName: item.topicName,
          path: pathArray,      
          leafName: leafName, 
          status: item.status || 'not_started',
          hasDoubt: !!item.hasDoubt,
          lastUpdated: item.lastUpdated,
          isCustom: true
        });
      }
    });

    res.status(200).json(flattenedTopics);
  } catch (err) {
    console.error("Syllabus GET Error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// 1. ADD A CUSTOM TOPIC OR SUBJECT
router.post("/dashboard/syllabus/add-custom", authenticate, async (req, res) => {
  try {
    const { username, subject, topicName } = req.body;
    
    // Find the target user (teacher adding for student, or student adding for self)
    const targetUser = await User.findOne({ username });
    if (!targetUser) return res.status(404).json({ error: "User not found" });

    // Push the custom topic directly into their personal progress array
    targetUser.syllabus.push({
      subject: subject,
      topicName: topicName,
      status: "not_started",
      hasDoubt: false,
      isCustom: true,  // 🚨 Tags it as custom so your GET route doesn't delete it!
      isHidden: false,
      lastUpdated: Date.now()
    });

    await targetUser.save();
    res.status(200).json({ message: "Custom topic added successfully!" });
  } catch (err) {
    console.error("Add Custom Topic Error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// 2. HIDE GLOBAL TOPIC OR DELETE CUSTOM TOPIC
router.delete("/dashboard/syllabus/remove", authenticate, async (req, res) => {
  try {
    const { username, topicId, isCustom } = req.body;
    const targetUser = await User.findOne({ username });
    if (!targetUser) return res.status(404).json({ error: "User not found" });

    if (isCustom) {
      // It's a custom topic, so we can safely delete it permanently from their profile
      targetUser.syllabus = targetUser.syllabus.filter(item => item._id.toString() !== topicId);
    } else {
      // It's a GLOBAL topic! We cannot delete it, so we just "hide" it for this user.
      const existingItem = targetUser.syllabus.find(i => 
        (i.itemId && i.itemId.toString() === topicId) || 
        (i._id && i._id.toString() === topicId)
      );

      if (existingItem) {
        existingItem.isHidden = true; // Mark existing progress as hidden
      } else {
        // If they never interacted with it, it's not in their array yet. 
        // We MUST add it just to flag it as hidden!
        targetUser.syllabus.push({
          itemId: topicId,
          isHidden: true
        });
      }
    }

    await targetUser.save();
    res.status(200).json({ message: "Topic removed from view!" });
  } catch (err) {
    console.error("Remove Topic Error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

router.get("/dashboard/syllabus/available-courses", authenticate, async (req, res) => {
  try {
    // Finds all unique 'classSemester' strings in your global Syllabus collection!
    const courses = await Syllabus.distinct("classSemester");
    res.status(200).json(courses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/dashboard/syllabus/subscribe", authenticate, async (req, res) => {
  try {
    const { username, courseName } = req.body;
    const targetUser = await User.findOne({ username });
    
    // Add the course name to their active list if it isn't there already
    if (!targetUser.activeSyllabuses) targetUser.activeSyllabuses = [];
    if (!targetUser.activeSyllabuses.includes(courseName)) {
      targetUser.activeSyllabuses.push(courseName);
      await targetUser.save();
    }
    
    res.status(200).json({ message: "Subscribed successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 🚨 NEW: SAFE READ-ONLY PREVIEW ROUTE
router.get("/dashboard/syllabus/blueprint", authenticate, async (req, res) => {
  try {
    const { course } = req.query;
    if (!course) return res.status(400).json({ error: "Course name required" });

    // 1. Fetch the master document for this course
    const syllabusDocs = await Syllabus.find({ classSemester: course });
    if (!syllabusDocs || syllabusDocs.length === 0) return res.status(200).json([]);

    const flattenedTopics = [];

    // 2. Flatten it exactly how the frontend likes it (without checking user progress)
    syllabusDocs.forEach(syllabus => {
      if (!syllabus.subjects) return;
      syllabus.subjects.forEach(subject => {
        if (!subject.chapters) return;
        subject.chapters.forEach(chapter => {
          if (!chapter.topics) return;
          chapter.topics.forEach(topic => {
            
            // Helper to push formatted topics
            const pushTopic = (item, pathArray) => {
              if (!item || !item._id) return;
              flattenedTopics.push({
                _id: item._id.toString(),
                id: item._id.toString(),
                subject: subject.title || "General",
                topicName: [...pathArray, item.title].join(' > '), 
                path: pathArray,      
                leafName: item.title, 
                status: 'not_started', // Preview is always unstarted
                hasDoubt: false
              });
            };

            if (topic.subtopics && topic.subtopics.length > 0) {
              topic.subtopics.forEach(sub => {
                if (sub.subSubtopics && sub.subSubtopics.length > 0) {
                  sub.subSubtopics.forEach(subSub => pushTopic(subSub, [chapter.title, topic.title, sub.title]));
                } else {
                  pushTopic(sub, [chapter.title, topic.title]);
                }
              });
            } else {
              pushTopic(topic, [chapter.title]);
            }
          });
        });
      });
    });

    res.status(200).json(flattenedTopics);
  } catch (err) {
    console.error("Blueprint GET Error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// 🚨 NEW REORDER ROUTE
router.put("/dashboard/syllabus/reorder", authenticate, async (req, res) => {
  try {
    const { username, updates } = req.body; // Expects: [{ id: "...", order: 1 }, ...]
    const targetUser = await User.findOne({ username });
    if (!targetUser) return res.status(404).json({ error: "User not found" });

    updates.forEach(u => {
      // Finds the specific topic by its _id or original itemId
      const item = targetUser.syllabus.find(s => 
        (s._id && s._id.toString() === u.id) || 
        (s.itemId && s.itemId.toString() === u.id)
      );
      if (item) item.order = u.order;
    });

    await targetUser.save();
    res.status(200).json({ message: "Order updated successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// Registration route
router.post("/register", async (req, res) => {
  const {
    photo,
    name,
    username,
    email,
    password,
    cpassword,
    dob,
    phone,
    declaration,
    role,
  } = req.body;
  // Anything else in the body (isAdmin, isVerifiedStaff, isCuTeTeam, isEmailVerified...) is ignored.

  if (!name || !email || !password || !cpassword || !username) {
    return res.status(400).json({ error: "Empty field(s)." });
  }

  try {
    // U9: "John" and "john" are the same username (matches /check-username)
    const cleanUsername = String(username).trim();
    const usernameExist = await User.findOne({ username: { $regex: new RegExp(`^${escapeRegex(cleanUsername)}$`, "i") } }).select("_id");
    // U9: emails are stored lowercase, and one account per email
    const cleanEmail = String(email).toLowerCase().trim();
    const emailExist = await User.findOne({ email: { $regex: new RegExp(`^${escapeRegex(cleanEmail)}$`, "i") } }).select("_id");

    if (usernameExist) {
      return res.status(401).json({ error: "User already exists." });
    } else if (emailExist) {
      return res.status(409).json({ error: "An account with this email already exists. Please sign in instead." });
    } else if (String(password).length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters." });
    } else if (password !== cpassword) {
      return res.status(402).json({ error: "Passwords didn't match." });
    } else if (role && !SELF_SELECTABLE_ROLES.includes(role)) {
      return res.status(400).json({ error: "Invalid role." });
    } else {
      // U9: the email must have passed /verify-email in the last 5 minutes
      const verifiedMark = await OTP.findOne({ email: emailVerifiedKey(cleanEmail) });
      if (!verifiedMark) {
        return res.status(400).json({ error: "Please verify your email with the code first.", needsEmailVerification: true });
      }

      const user = new User({
        photo,
        name,
        username: cleanUsername,
        email: cleanEmail,
        password,
        dob,
        phone,
        declaration,
        role: role || "User",
        isEmailVerified: true,
      });

      try {
        await user.save();
      } catch (saveErr) {
        if (saveErr?.code === 11000) {
          return res.status(409).json({ error: saveErr?.keyPattern?.email ? "An account with this email already exists. Please sign in instead." : "User already exists." });
        }
        throw saveErr;
      }
      await OTP.deleteMany({ email: emailVerifiedKey(cleanEmail) }); // one use
      
      // 1. 🚨 NOTIFY ADMINS (In-App)
      try {
        const admins = await User.find({ isAdmin: true });
        const notifyPromises = admins.map((admin) => 
          sendAutoNotification(
            req.app,              // Socket.io instance
            admin._id,
            `🎉 New Registration: ${user.name} (@${user.username}) has joined!`,
            "manage-users",
            user.username // 🕵️‍♂️ Audit: Who is this new user?
          )
        );
        await Promise.all(notifyPromises);
      } catch (err) { console.error("Admin notify error:", err); }

      // 2. 🚨 SEND WELCOME/INVITATION EMAIL TO USER
      const welcomeHtml = welcomeTemplate(user.name || user.username);

      const mailOptions = {
        from: process.env.EMAIL,
        to: user.email,
        subject: "Welcome to Curious Team Learning! 🚀",
        // 🚨 Swap 'text' for 'html'
        html: welcomeHtml 
      };

      transporter.sendMail(mailOptions, (error, info) => {
        if (error) {
          console.error("Failed to send welcome email:", error);
        } else {
          console.log("Welcome email sent: " + info.response);
        }
      });
      
      // 3. Generate Token and Respond
      const token = signLoginToken(user);
      
      res.status(201).json({ 
        message: "Registration successful", 
        token,
        role: user.role,
        username: user.username,
        photo: user.photo,
        name: user.name,
        isAdmin: user.isAdmin,
        isNewUser: true 
      });
    }
  } catch (err) {
    console.log(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/signin", async (req, res) => {
  try {
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ error: "Empty field(s)" });
    }

    // Username (exact) or email (any case; older accounts may have capitals saved)
    const loginId = String(username).trim();
    const user = await User.findOne({ 
      $or: [
        { username: loginId },
        { email: { $regex: new RegExp(`^${escapeRegex(loginId.toLowerCase())}$`, "i") } }
      ]
    }).select("+password");

    // U10: limit wrong tries per account and per IP
    const attemptKeys = loginLimiter.keysFor(req, user?._id);
    if (await loginLimiter.isLocked(attemptKeys)) {
      return res.status(429).json({ error: loginLimiter.LOCKED_MESSAGE });
    }

    // 1. Check if user actually exists FIRST
    if (!user) {
      await loginLimiter.recordFailure(attemptKeys);
      return res.status(400).json({ error: "Wrong Credentials" });
    }

    // 2. Now it's safe to check if they are banned
    if (user.isBanned) {
      return res.status(403).json({ error: "Your account has been suspended. Please contact support." });
    }

    // Catch Google-Only users trying to use a password before they set one
    if (!user.password) {
      return res.status(400).json({ 
        error: "You originally signed up with Google! Please click 'Sign in with Google' or use 'Forgot Password' to create a manual password." 
      });
    }

    // 3. Check the password
    const isMatched = await bcrypt.compare(password, user.password);

    if (!isMatched) {
      await loginLimiter.recordFailure(attemptKeys);
      return res.status(400).json({ error: "Wrong Credentials" });
    }
    await loginLimiter.clearAccount(attemptKeys);

    // 4. Generate Token (Set to 14 days)
    const token = signLoginToken(user);

    // 🚨 FIX: Change cookie fallback lifespan to match 14 days in milliseconds
    const fourteenDaysInMs = 14 * 24 * 60 * 60 * 1000; 
    const cookieExpire = process.env.COOKIEEXPIRE ? Number(process.env.COOKIEEXPIRE) : fourteenDaysInMs;
    
    const options = {
      expires: new Date(Date.now() + cookieExpire), 
      httpOnly: true,
      // 🚨 CRITICAL PRODUCTION FLAGS: Required for cross-domain cookies (Vercel client -> Render backend)
      secure: process.env.NODE_ENV === "production", 
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax"
    };

    res.status(200).cookie("token", token, options).json({
      message: "You are in",
      role: user.role,
      username: user.username,
      token,
      photo: user.photo,
      name: user.name,
      isAdmin: user.isAdmin,
    });
    
  } catch (err) {
    console.error("Sign In Error:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST route for admission form submission
router.post("/admission/:username", authenticate, async (req, res) => {
  const username = req.params.username;
  try {
    // Only the student themselves or an admin may change these details
    if (req.user.username !== username && !req.user.isAdmin) {
      return res.status(403).json({ error: "You can only edit your own admission details." });
    }

    const {
      name,
      email,
      dob,
      address,
      userphoto,
      usersign,
      userparentsign,
      gender,
      phone,
      altphone,
      adddeclaration,
      classorsem,
      chosensubs,
      schoolorcollege,
      semorclg,
      fatherName,
      fatherOcc,
      motherName,
      motherOcc,
    } = req.body;

    // Validate required fields
    if (
      !name ||
      !email ||
      !dob ||
      !address ||
      !gender ||
      !phone ||
      (classorsem === "13" && !semorclg) ||
      !adddeclaration ||
      !classorsem ||
      !chosensubs?.length ||
      !schoolorcollege ||
      !fatherName ||
      !fatherOcc ||
      !motherName ||
      !motherOcc
    ) {
      return res.status(400).json({ error: "Empty field(s) or invalid data." });
    }

    // Check if the student already exists
    let existingStudent = await User.findOne({ username });

    if (existingStudent) {
      // Update existing student record. The login email is changed only by an admin,
      // because "Forgot password" goes to it.
      if (req.user.isAdmin) existingStudent.email = email;
      existingStudent.dob = dob;
      existingStudent.address = address;
      existingStudent.userphoto = userphoto;
      existingStudent.usersign = usersign;
      existingStudent.userparentsign = userparentsign;
      existingStudent.gender = gender;
      existingStudent.phone = phone;
      existingStudent.altphone = altphone;
      existingStudent.adddeclaration = adddeclaration;
      existingStudent.classorsem = classorsem;
      existingStudent.chosensubs = chosensubs;
      existingStudent.schoolorcollege = schoolorcollege;
      existingStudent.semorclg = semorclg;
      existingStudent.fatherName = fatherName;
      existingStudent.fatherOcc = fatherOcc;
      existingStudent.motherName = motherName;
      existingStudent.motherOcc = motherOcc;

      await existingStudent.save();
      return res
        .status(200)
        .json({ message: "Student record updated successfully" });
    }
    return res.status(404).json({ error: "Student not found" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET student data by username
// router.get("/students/:username", async (req, res) => {
//   const username = req.params.username;

//   try {
//     // Find student by username in the database
//     const student = await User.findOne({ username, role: "Student" });

//     if (!student) {
//       return res.status(404).json({ error: "Student not found" });
//     }

//     res.status(200).json(student);
//   } catch (error) {
//     console.error("Error fetching student:", error);
//     res.status(500).json({ error: "Server error" });
//   }
// });

// 🚨 ADD 'authenticate' middleware here to protect the route!
router.post("/change-password", authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!newPassword) {
      return res.status(400).json({ error: "New password is required" });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters." });
    }

    const userId = req.user._id; 
    let user = await User.findById(userId);
    
    if (!user) return res.status(400).json({ error: "User not found" });

    // 🚨 SMART CHECK: Only verify currentPassword if they actually have one!
    if (user.password) {
      if (!currentPassword) {
         return res.status(400).json({ error: "Please enter your current password to change it." });
      }
      const isMatched = await bcrypt.compare(currentPassword, user.password);
      if (!isMatched) {
        return res.status(400).json({ error: "Wrong current password" });
      }
    }

    // 1. Update Password (Your pre-save hook handles the hashing). U10: bumping
    //    tokenVersion logs out every other device; this one gets a fresh token below.
    user.password = newPassword;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    const freshToken = signLoginToken(user);

    // 2. IN-APP NOTIFICATION
    await sendAutoNotification(
      req.app,
      user._id,
      "🔒 Security Alert: Your password was successfully updated.",
      "settings",
      req.user.username 
    );

    // 3. EMAIL NOTIFICATION
    const emailHtml = actionTemplate(
      user.name || user.username,
      "Security Alert: Password Updated",
      "Your account password was successfully set/updated. You can now use this to log in.",
      "#f59e0b" 
    );

    const mailOptions = {
      from: process.env.EMAIL,
      to: user.email,
      subject: "Password Updated Successfully",
      html: emailHtml
    };

    transporter.sendMail(mailOptions, (error, info) => {
      if (error) console.error("Failed to send password change email:", error);
    });

    res.status(200).json({ message: "Password updated successfully! Other devices have been signed out.", token: freshToken });
  } catch (error) {
    console.error("Change Password Error:", error);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/reset-password", async (req, res) => {
  try {
    const { username } = req.body;
    let user = await User.findOne({ username });

    if (!user) return res.status(400).json({ error: "User not found" });
    if (!user.email) return res.status(400).json({ error: "No email associated with this user." });

    // 1. Generate link (Ensure process.env.TOKEN_SECRET exists in your .env file!)
    // U10: single-use link with its own secret (see utils/authTokens.js)
    const token = signResetToken(user);
    
    // Pro-tip: Use an env variable for the frontend URL so it works in production too!
    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
    const resetLink = `${frontendUrl}/forget-password/${token}`; // Match your React Route path!

    // 2. Generate HTML
    // 🚨 WARNING: Ensure 'resetPasswordTemplate' is required at the top of this file!
    const resetHtml = resetPasswordTemplate(user.name || user.username, resetLink);

    // 3. Send Email
    const mailOptions = {
      from: process.env.EMAIL,
      to: user.email,
      subject: "Password Reset Request - CuTe Learning",
      html: resetHtml 
    };

    // 🚨 WARNING: Ensure 'transporter' (Nodemailer) is defined/imported in this file!
    transporter.sendMail(mailOptions, (error, info) => {
      if (error) {
        console.error("🔥 Nodemailer Error:", error);
        return res.status(500).json({ error: "Failed to send email. Check server logs." });
      }
      res.status(200).json({ message: "Password reset link sent to your email" });
    });
    
  } catch (error) {
    // 🚨 THIS LOG WILL TELL YOU EXACTLY WHAT CRASHED!
    console.error("🔥 Crash in /reset-password route:", error);
    res.status(500).json({ error: "Server error" });
  }
});

// Add this in your backend routes file
router.get("/reset-password/:token", async (req, res) => {
  try {
    const { token } = req.params;
    const user = await verifyResetToken(token, User);
    if (!user) return res.status(400).json({ error: "Invalid or expired link" });
    res.status(200).json({ valid: true });
  } catch (error) {
    res.status(400).json({ error: "Invalid or expired link" });
  }
});
// Reset password confirmation route
router.post("/reset-password/:token", async (req, res) => {
  try {
    const { token } = req.params;
    const { newPassword } = req.body;

    if (!newPassword) {
      return res.status(400).json({ error: "New password is required" });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters." });
    }

    // 1. U10: the link must be valid, unexpired and unused (it dies once the password changes)
    const resetUser = await verifyResetToken(token, User);
    if (!resetUser) {
      return res.status(400).json({ error: "This reset link is invalid, expired or already used. Please request a new one." });
    }
    const userId = resetUser._id;

    // 2. MANUALLY HASH THE PASSWORD
    // By hashing it here, we don't have to rely on Mongoose pre-save hooks which can be finicky.
    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    // 3. USE `updateOne` INSTEAD OF `user.save()`
    // This safely updates ONLY the password and ignores all other strict schema validations!
    // Only if the password is still the one the link was made for (two clicks at once)
    const result = await User.updateOne(
      { _id: userId, password: resetUser.password },
      { $set: { password: hashedPassword }, $inc: { tokenVersion: 1 } } // logs out every device
    );

    if (result.matchedCount === 0) {
      return res.status(400).json({ error: "This reset link has already been used. Please request a new one." });
    }

    res.status(200).json({ message: "Password has been reset successfully" });
    
  } catch (error) {
    console.error("🔥 Server error during password reset:", error);
    res.status(500).json({ error: "An unexpected server error occurred." });
  }
});

// ==========================================
// 1. GENERATE OTP ROUTE (Signup Proof)
// ==========================================
router.post("/generate-otp", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email is required" });

    // 🚨 1. NORMALIZE THE EMAIL
    // This forces everything to lowercase and removes accidental spaces
    const cleanEmail = email.toLowerCase().trim();

    // Generate a 6-digit OTP
    const generatedOtp = generateOtp();
    
    // 🚨 2. Use 'cleanEmail' for all database operations
    await OTP.deleteMany({ email: cleanEmail });
    await OTP.create({ email: cleanEmail, otp: generatedOtp });

    // Send the Email
    const mailOptions = {
      from: process.env.EMAIL,
      to: cleanEmail, // 🚨 Use 'cleanEmail' here too
      subject: "Email Verification - CuTe Learning",
      html: otpTemplate(generatedOtp),
    };

    transporter.sendMail(mailOptions, (error, info) => {
      if (error) {
        console.error("Error sending email:", error);
        res.status(500).send({ error: "Failed to send OTP" });
      } else {
        res.status(200).send({ message: "OTP sent successfully" });
      }
    });
  } catch (err) {
    console.error("OTP Gen Error:", err);
    res.status(500).send({ error: "Server error" });
  }
});

// ==========================================
// 2. VERIFY OTP ROUTE (Signup Proof & Smart Hydration)
// ==========================================
router.post("/verify-email", async (req, res) => {
  try {
    const { email, otp } = req.body; 

    // 🚨 1. NORMALIZE INPUTS
    if (!email || !otp) return res.status(400).send({ error: "Email and OTP are required" });
    const cleanEmail = email.toLowerCase().trim();

    // 🚨 2. Check the newest code (counts wrong tries; deleted after 5 or on success)
    const check = await checkOtp(cleanEmail, otp);
    if (!check.ok) {
      return res.status(401).send({ error: check.message });
    }

    // Remember for 30 minutes that this email passed, so /register can mark it verified
    // (U9: register now requires it). OTP docs expire 5 minutes after createdAt, so the
    // marker's createdAt is set 25 minutes ahead to give time to finish the form.
    await OTP.deleteMany({ email: emailVerifiedKey(cleanEmail) });
    await OTP.create({ email: emailVerifiedKey(cleanEmail), otp: "verified", createdAt: new Date(Date.now() + 25 * 60 * 1000) });

    {

      // 🚨 3. SMART HYDRATION: Check if this user already exists in the system
      const existingUser = await User.findOne({ email: cleanEmail });

      if (existingUser) {
        // Send back the existing data to pre-fill the frontend form
        res.status(200).send({ 
          message: "Verification successful",
          existingUser: true,
          user: {
            name: existingUser.name,
            username: existingUser.username,
            dob: existingUser.dob
          }
        });
      } else {
        // Normal flow for a brand new user
        res.status(200).send({ 
          message: "Verification successful",
          existingUser: false 
        });
      }
    }
  } catch (err) {
    console.error("OTP Verify Error:", err);
    res.status(500).send({ error: "Server error" });
  }
});

// ==========================================
// 3. VERIFY OTP & LOGIN ROUTE (For Resume Drop)
// ==========================================
router.post("/verify-otp-login", async (req, res) => {
  try {
    const { email, otp } = req.body; 

    // 🚨 1. NORMALIZE INPUTS
    if (!email || !otp) return res.status(400).json({ error: "Email and OTP are required" });
    const cleanEmail = email.toLowerCase().trim();

    // 🚨 2. Verify the OTP (counts wrong tries; deleted after 5 or on success)
    const check = await checkOtp(cleanEmail, otp);
    if (!check.ok) {
      return res.status(401).json({ error: check.message });
    }

    // 3. Find the existing user in the database
    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      return res.status(404).json({ error: "Account not found." });
    }


    if (user.isBanned) {
      return res.status(403).json({ error: "Your account has been suspended. Please contact support.", banned: true });
    }

    // 5. Generate the login token (carries tokenVersion, see utils/authTokens.js)
    const token = signLoginToken(user, "7d");

    // 6. Send back the token and user details to log them in
    res.status(200).json({ 
      message: "Login successful", 
      token, 
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        username: user.username
      } 
    });

  } catch (err) {
    console.error("OTP Login Error:", err);
    res.status(500).json({ error: "Server error during login" });
  }
});

// Profile edit route
router.post("/profile-edit", authenticate, async (req, res) => {
  try {
    const { phone, altphone, address, photo } = req.body;

    // Always edit the logged-in user, never the username in the body
    let user = await User.findById(req.userId);
    if (!user) {
      return res.status(400).json({ error: "User not found" });
    }

    user.photo = photo || user.photo;
    user.phone = phone || user.phone;
    user.altphone = altphone || user.altphone;
    user.address = address || user.address;

    await user.save();

    const safeUser = user.toObject();
    delete safeUser.password;
    res.status(200).json({ message: "Profile updated successfully", user: safeUser });
  } catch (error) {
    res.status(500).json({ error: "Internal server error" });
  }
});

// Profile retrieval route
router.get("/profile", authenticate, async (req, res) => {
  try {
    const user = await User.findById(req.userId)
      .select("-password")
      .populate("posts")
      .populate({ path: "followers following", select: PUBLIC_USER_CARD_FIELDS })
      .lean(); 

    if (!user) return res.status(400).json({ error: "User not found" });

    const counselorProfile = await Counselor.findOne({ user: user._id, isActive: true });
    user.isCounselor = !!counselorProfile;

    // ==========================================
    // 🛡️ SMART TOKEN RENEWAL
    // ==========================================
    // req.exp is the expiration timestamp (in seconds) attached by your authenticate middleware
    const currentTime = Math.floor(Date.now() / 1000);
    const timeLeft = req.exp - currentTime; // How many seconds left on the token?
    
    const sevenDaysInSeconds = 7 * 24 * 60 * 60;

    let newToken = null;

    // ONLY generate a new token if the current one has less than 7 days left!
    if (timeLeft < sevenDaysInSeconds) {
      console.log(`[AUTH] Token running low (${Math.round(timeLeft/86400)} days left). Issuing renewal for ${user.username}`);
      
      newToken = signLoginToken(user);

      const cookieExpire = process.env.COOKIEEXPIRE ? Number(process.env.COOKIEEXPIRE) : (14 * 24 * 60 * 60 * 1000);
      res.cookie("token", newToken, {
        expires: new Date(Date.now() + cookieExpire), 
        httpOnly: true,
        secure: process.env.NODE_ENV === "production", 
        sameSite: process.env.NODE_ENV === "production" ? "none" : "lax"
      });
    }

    // Send profile data (and newToken ONLY if it was generated)
    res.status(200).json({ 
      message: "Profile retrieved", 
      user,
      newToken 
    });

  } catch (error) {
    if (error.name === "JsonWebTokenError") return res.status(401).json({ error: "Invalid token" });
    res.status(500).json({ error: "Internal server error" });
  }
});

//userlist for sending follow request
router.get("/userlist", authenticate, async (req, res) => {
  try {
    const testIds = await hiddenTestAccountIds(req.user);
    const users = await User.find(testIds.length ? { _id: { $nin: testIds } } : {}).select("_id username name ");
    res.status(200).json({success:true, message:" users fatches successfully",users});
  } catch (error) {
    console.error("Error fetching user list:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// Sign out route
router.post("/signout", (req, res) => {
  try {
    res.clearCookie("token");
    res.status(200).json({ message: "Signed out successfully" });
  } catch (error) {
    res.status(500).json({ error: "Server error" });
  }
});

//gapi
router.get("", (req, res) => {
  try {
  } catch (error) {}
});

// Route to get a user's public profile
router.get("/profile/:username", async (req, res) => {
  const { username } = req.params;

  try {
    // Public page: only what a visitor should see, never hashes, contact details or reports
    const user = await User.findOne({ username })
      .select(PUBLIC_PROFILE_FIELDS)
      .populate({ path: "followers following", select: PUBLIC_USER_CARD_FIELDS })
      .populate({
        // Only live posts (scheduled ones stay private until they go out), each with its
        // author and commenters filled in so the cards can show names and photos
        path: "posts",
        match: { status: { $ne: "scheduled" } },
        options: { sort: { createdAt: -1 } },
        populate: [
          { path: "userId", select: PUBLIC_USER_CARD_FIELDS },
          { path: "comments.user", select: PUBLIC_USER_CARD_FIELDS },
          { path: "comments.replies.user", select: PUBLIC_USER_CARD_FIELDS }
        ]
      });

    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    res.status(200).json({
      success: true,
      user: user,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ==========================================
// 1. CHECK IF FOLLOWING
// ==========================================
// U7: the logged-in user (from the token) is always the follower; the body only names the target.
router.post("/checkfollowing", optionalAuth, async (req, res) => {
  try {
    const { targetUsername } = req.body;
    // Guests obviously aren't following anyone
    if (!req.user || !targetUsername) {
      return res.status(200).json({ following: false });
    }

    const targetUser = await User.findOne({ username: targetUsername }).select("followers");
    if (!targetUser) {
      return res.status(404).json({ message: "User not found" });
    }

    const isFollowing = targetUser.followers.some(
      (id) => id.toString() === req.user._id.toString()
    );

    res.status(200).json({ following: isFollowing });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 2. FOLLOW A USER
// ==========================================
router.post("/follow", authenticate, async (req, res) => {
  try {
    const targetUsername = req.body.targetUserId || req.body.targetUsername;
    const currentUser = req.user;
    const targetUser = await User.findOne({ username: targetUsername }).select("_id");

    if (!targetUser) return res.status(404).json({ message: "User not found" });

    // Prevent following yourself!
    if (currentUser._id.toString() === targetUser._id.toString()) {
      return res.status(400).json({ message: "You cannot follow yourself" });
    }

    // $addToSet keeps it idempotent even if the button is tapped twice at once
    const result = await User.updateOne(
      { _id: currentUser._id, following: { $ne: targetUser._id } },
      { $addToSet: { following: targetUser._id } }
    );
    await User.updateOne({ _id: targetUser._id }, { $addToSet: { followers: currentUser._id } });

    if (result.modifiedCount > 0) {
      // Send a ping to the user who just gained a follower
      await sendAutoNotification(
        req.app,
        targetUser._id,
        `👋 ${currentUser.name || currentUser.username} started following you!`,
        `profile/${currentUser.username}`,
        currentUser.username
      );
    }

    res.status(200).json({ success: true, message: "Successfully followed" });
  } catch (err) {
    console.error("Follow route error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 3. UNFOLLOW A USER
// ==========================================
router.post("/unfollow", authenticate, async (req, res) => {
  try {
    const targetUsername = req.body.targetUserId || req.body.targetUsername;
    const targetUser = await User.findOne({ username: targetUsername }).select("_id");

    if (!targetUser) return res.status(404).json({ message: "User not found" });

    await User.updateOne({ _id: req.user._id }, { $pull: { following: targetUser._id } });
    await User.updateOne({ _id: targetUser._id }, { $pull: { followers: req.user._id } });

    res.status(200).json({ success: true, message: "Successfully unfollowed" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// GLOBAL USER SEARCH (logged-in users only; U11)
// ==========================================
router.get("/search-users", authenticate, async (req, res) => {
  try {
    const query = searchText(req.query.q);
    if (!query) return res.status(200).json([]);

    // Finds users where username OR name matches the query (case-insensitive)
    const testIds = await hiddenTestAccountIds(req.user);
    const users = await User.find({
      $or: [
        { username: { $regex: query, $options: "i" } },
        { name: { $regex: query, $options: "i" } }
      ],
      ...(testIds.length ? { _id: { $nin: testIds } } : {})
    })
    .select("name username photo role isVerifiedStaff isAdmin") // Only send what we need for the search results
    .limit(8);

    // canTeach = may be assigned to CuTe classes (verified teacher or admin). The raw
    // admin/verification flags stay on the server.
    res.status(200).json(users.map((u) => ({
      _id: u._id, name: u.name, username: u.username, photo: u.photo, role: u.role,
      canTeach: isVerifiedTeacher(u) || !!u.isAdmin,
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 🔍 Search available students by name or username
router.get("/search-students", authenticate, async (req, res) => {
  try {
    const searchQuery = searchText(req.query.q);

    // If the input is empty, return nothing
    if (!searchQuery) return res.status(200).json([]);

    const testIds = await hiddenTestAccountIds(req.user);
    const students = await User.find({
      role: "Student", // Only search for students
      ...(testIds.length ? { _id: { $nin: testIds } } : {}),
      $or: [
        { name: { $regex: searchQuery, $options: "i" } },
        { username: { $regex: searchQuery, $options: "i" } }
      ]
    })
    .limit(5) // Only return top 5 results to keep the dropdown clean
    .select("name username _id"); // Only send necessary data

    res.status(200).json(students);
  } catch (err) {
    console.error("Student Search Error:", err);
    res.status(500).json({ error: "Failed to search students" });
  }
});

// Toggle Ban Status Route
router.put("/user/toggle-ban/:username", authenticate, async (req, res) => {
  try {
    // 1. Check if the person making the request is an Admin
    const requester = await User.findById(req.userId || req.user._id);
    if (!requester || !requester.isAdmin) {
      return res.status(403).json({ error: "Unauthorized: Admins only." });
    }

    // 2. Find and update the target user
    const user = await User.findOne({ username: req.params.username });
    if (!user) return res.status(404).json({ error: "User not found" });

    // Flip the status
    user.isBanned = !user.isBanned; 
    await user.save();

    // 3. 🚨 DYNAMIC NOTIFICATION MESSAGES
    const isNowBanned = user.isBanned;
    
    const appMessage = isNowBanned 
      ? "🚫 Your account has been suspended by an Administrator." 
      : "✅ Your account suspension has been lifted. Welcome back!";
      
    const emailSubject = isNowBanned 
      ? "Account Suspension Notice - CuTe Learning" 
      : "Account Restored - CuTe Learning";
      
    const emailBody = isNowBanned
      ? `Hi ${user.name || user.username},\n\nYour account on Curious Team Learning has been suspended by an Administrator. If you believe this is a mistake, please reply to this email to contact our support team.`
      : `Hi ${user.name || user.username},\n\nGood news! Your account suspension on Curious Team Learning has been lifted. You may now log in and resume using the platform.`;

    // 4. 🚨 IN-APP NOTIFICATION (For the audit trail / when they return)
    await sendAutoNotification(
        req.app,              // Socket.io instance
      user._id, 
      appMessage, 
      "settings", // Teleports them to settings if they click it after an unban
      req.user.username, // Indicates who triggered the notification
      { allowBanned: true } // the suspension notice itself still reaches them
    );

    // RC5: close the suspended user's open live connections (notifications, WhatsApp
    // inbox). Rejoining needs a valid login, which a suspended account no longer has.
    if (isNowBanned) {
      const io = req.app.get("io");
      if (io) {
        try {
          io.in(user.username).disconnectSockets(true);
          const sockets = await io.fetchSockets();
          sockets.filter((sock) => sock.data?.username === user.username).forEach((sock) => sock.disconnect(true));
        } catch (err) {
          console.error("Could not close the suspended user's live connections:", err.message);
        }
      }
    }

    // 5. 🚨 EMAIL NOTIFICATION
    const emailHtml = actionTemplate(
      user.name || user.username,
      isNowBanned ? "Account Suspension Notice" : "Account Restored",
      isNowBanned 
        ? "Your account on Curious Team Learning has been suspended by an Administrator. If you believe this is a mistake, please contact our support team."
        : "Good news! Your account suspension has been lifted. You may now log in and resume using the platform.",
      isNowBanned ? "#991b1b" : "#10b981" // Red for Ban, Green for Restore
    );

    const mailOptions = {
      from: process.env.EMAIL,
      to: user.email,
      subject: isNowBanned ? "Account Suspension - CuTe Learning" : "Account Restored - CuTe Learning",
      html: emailHtml
    };

    transporter.sendMail(mailOptions, (error, info) => {
      if (error) console.error("Failed to send ban toggle email:", error);
    });

    res.status(200).json({ 
      message: `User ${isNowBanned ? 'banned' : 'unbanned'} successfully.`, 
      isBanned: user.isBanned 
    });
  } catch (error) {
    console.error("Ban Toggle Error:", error);
    res.status(500).json({ error: "Failed to toggle ban status." });
  }
});

// 1. GET: Fetch all teachers waiting for approval

router.put("/admin/verify-teacher/:id", authenticate, async (req, res) => {
  try {
    if (!req.user.isAdmin) return res.status(403).json({ error: "Nice try. Admins only." });

    const teacherId = req.params.id;
    const updatedTeacher = await User.findByIdAndUpdate(
      teacherId,
      { 
        isVerifiedStaff: true,
        staffApprovalRequested: false // 🚨 Clears them from the waiting list
      },
      { returnDocument: "after" } // Returns the updated document so we have their email!
    );

    if (!updatedTeacher) {
      return res.status(404).json({ error: "Teacher not found." });
    }

    // 1. 🚨 IN-APP NOTIFICATION (You confirmed this works!)
    await sendAutoNotification(
        req.app,              // Socket.io instance
      updatedTeacher._id,
      "🎉 Congratulations! Your request for Verified Staff status has been approved.",
      "profile", // Teleports them to their profile to see their shiny new status!
      req.user.username // Indicates who triggered the notification
    );

    // 2. 🚨 EMAIL NOTIFICATION (Wrapped safely so we can see errors!)
    try {
      // If actionTemplate is not imported at the top of your file, this will crash right here!
      const emailHtml = actionTemplate(
        updatedTeacher.name || updatedTeacher.username,
        "Application Approved! 🍎",
        "Great news! Your application for Verified Staff status on Curious Team Learning has been officially approved. You now have full access to our teacher tools and management panels.",
        "#10b981" // Success Green
      );

      const mailOptions = {
        from: process.env.EMAIL,
        to: updatedTeacher.email,
        subject: "Application Approved! Welcome to the Team 🍎",
        html: emailHtml 
      };

      // Changed to await so the server doesn't skip it
      const info = await transporter.sendMail(mailOptions);
      console.log("✅ MAIL SENT SUCCESSFULLY:", info.response);

    } catch (emailError) {
      // 🚨 THIS WILL FINALLY TELL US WHY THE EMAIL IS FAILING
      console.error("❌ EMAIL SYSTEM FAILED:", emailError.message);
    }

    res.status(200).json({ message: "Teacher approved successfully!" });
  } catch (err) {
    // 🚨 Added console.error so future bugs aren't invisible
    console.error("🚨 CRITICAL ROUTE ERROR:", err);
    res.status(500).json({ error: "Server error approving teacher." });
  }
});

router.put("/admin/reject-teacher/:id", authenticate, async (req, res) => {
  try {
    if (!req.user.isAdmin) return res.status(403).json({ error: "Admins only." });

    const teacherId = req.params.id;
    const updatedTeacher = await User.findByIdAndUpdate(
      teacherId,
      { 
        staffApprovalRequested: false // 🚨 Just clears the flag, doesn't verify them
      },
      { returnDocument: "after" } // 🚨 Added this so we can grab their email for the notification!
    );

    if (!updatedTeacher) {
      return res.status(404).json({ error: "Teacher not found." });
    }

    // 1. 🚨 IN-APP NOTIFICATION
    await sendAutoNotification(
        req.app,              // Socket.io instance
      updatedTeacher._id,
      "ℹ️ Your request for Verified Staff status was reviewed and declined at this time.",
      "settings", // Teleports them to settings 
      req.user.username // Indicates that the Admin triggered this change
    );

    // 2. 🚨 EMAIL NOTIFICATION
    const mailOptions = {
      from: process.env.EMAIL,
      to: updatedTeacher.email,
      subject: "Update on your Staff Application",
      text: `Hi ${updatedTeacher.name || updatedTeacher.username},\n\nThank you for applying for Verified Staff status on Curious Team Learning. After review, we are unable to approve your request at this time.\n\nIf you believe you are missing required profile information, you may update your profile and try again later, or contact our support team for more details.\n\nBest,\nCurious Team Learning`,
    };

    transporter.sendMail(mailOptions, (error, info) => {
      if (error) console.error("Failed to send teacher rejection email:", error);
    });

    res.status(200).json({ message: "Teacher request rejected." });
  } catch (error) {
    res.status(500).json({ error: "Failed to reject teacher." });
  }
});

// ✅ VERIFY PARENT (With Socket.io + Email)
router.put("/admin/verify-parent/:id", authenticate, async (req, res) => {
  try {
    if (!req.user.isAdmin) return res.status(403).json({ error: "Unauthorized access." });

    const parentId = req.params.id;
    const updatedParent = await User.findByIdAndUpdate(
      parentId,
      { 
        isVerifiedParent: true,
        parentVerificationRequested: false 
      },
      { returnDocument: "after" } 
    );

    if (!updatedParent) {
      return res.status(404).json({ error: "Parent not found." });
    }

    // 1. 🚨 IN-APP NOTIFICATION (Socket + DB)
    await sendAutoNotification(
      req.app,               
      updatedParent._id,
      "🛡️ Welcome to Expert Connect! Your Parent Verification has been approved.",
      "expert-connect", // 🚀 Teleports them straight to the messaging panel!
      req.user.username 
    );

    // 2. 🚨 EMAIL NOTIFICATION
    const emailHtml = actionTemplate(
      updatedParent.name || updatedParent.username,
      "Verification Approved! ❤️",
      "We are happy to inform you that your Parent Verification has been officially approved. You now have full access to Expert Connect, where you can consult with our verified educators directly.",
      "#f43f5e" // Rose-500 for the Love/Parent vibe
    );

    const mailOptions = {
      from: process.env.EMAIL,
      to: updatedParent.email,
      subject: "Your Account is Now Verified! ❤️",
      html: emailHtml
    };

    transporter.sendMail(mailOptions, (error, info) => {
      if (error) console.error("Failed to send parent approval email:", error);
      else console.log("✅ MAIL SENT:", info.response);
    });

    res.status(200).json({ message: "Parent verified successfully!" });
  } catch (err) {
    res.status(500).json({ error: "Server error approving parent." });
  }
});

// ❌ REJECT PARENT (With Socket.io + Email)
router.put("/admin/reject-parent/:id", authenticate, async (req, res) => {
  try {
    if (!req.user.isAdmin) return res.status(403).json({ error: "Admins only." });

    const parentId = req.params.id;
    const updatedParent = await User.findByIdAndUpdate(
      parentId,
      { parentVerificationRequested: false },
      { returnDocument: "after" }
    );

    if (!updatedParent) {
      return res.status(404).json({ error: "Parent not found." });
    }

    // 1. 🚨 IN-APP NOTIFICATION
    await sendAutoNotification(
      req.app,               
      updatedParent._id,
      "ℹ️ Your Parent Verification request was reviewed and declined at this time.",
      "settings", 
      req.user.username 
    );

    // 2. 🚨 EMAIL NOTIFICATION
    const mailOptions = {
      from: process.env.EMAIL,
      to: updatedParent.email,
      subject: "Update on your Parent Verification",
      text: `Hi ${updatedParent.name || updatedParent.username},\n\nThank you for requesting verification on Curious Team Learning. After review, we are unable to approve your request at this time.\n\nPlease ensure your profile information is complete before requesting again. If you have questions, please reach out to our admin team.\n\nBest,\nCurious Team Learning`,
    };

    transporter.sendMail(mailOptions, (error, info) => {
      if (error) console.error("Failed to send parent rejection email:", error);
    });

    res.status(200).json({ message: "Parent request rejected." });
  } catch (error) {
    res.status(500).json({ error: "Failed to reject parent." });
  }
});

// GET Master Security Audit Log (Admins Only)
router.get("/admin/audit-log", authenticate, async (req, res) => {
  try {
    // 1. Hard Security Check
    const admin = await User.findById(req.userId);
    if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Access Denied. Admins only." });

    // U13: the audit log keeps 1 year of events (users' own notifications clear after 7 days)
    const saved = await AuditLog.find({}).sort({ date: -1 }).limit(200).lean();

    // Users' current notifications add the read/unread state, plus anything from before
    // the audit log existed
    const users = await User.find({}, "username notifications").lean();
    const readState = new Map();
    let platformLogs = [];
    users.forEach(user => {
      (user.notifications || []).forEach(notif => {
        if (notif._id) readState.set(String(notif._id), !!notif.isRead);
        platformLogs.push({
          id: notif._id,
          recipient: user.username,
          triggeredBy: notif.triggeredBy || "System",
          action: notif.message,
          timestamp: notif.date,
          link: notif.link,
          isRead: notif.isRead
        });
      });
    });
    const savedIds = new Set(saved.map((e) => String(e._id)));
    platformLogs = platformLogs.filter((e) => !e.id || !savedIds.has(String(e.id)));
    saved.forEach((e) => platformLogs.push({
      id: e._id,
      recipient: e.recipient,
      triggeredBy: e.triggeredBy || "System",
      action: e.action,
      timestamp: e.date,
      link: e.link,
      isRead: readState.has(String(e._id)) ? readState.get(String(e._id)) : true,
    }));

    // Sort: Newest first
    platformLogs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    // 5. Send the latest 200 events so the browser doesn't lag
    res.status(200).json(platformLogs.slice(0, 200));

  } catch (error) {
    console.error("Audit Log Error:", error);
    res.status(500).json({ error: "Failed to generate audit log" });
  }
});

// ==========================================
// ADMIN: TOGGLE STUDENT SOCIAL MEDIA ACCESS
// ==========================================
router.put('/admin/users/:userId/social-override', authenticate, async (req, res) => {
  try {
    // 1. Verify the person making the request is actually an admin
    const adminUser = await User.findById(req.user ? req.user._id : req.userId);
    if (!adminUser || !adminUser.isAdmin) {
      return res.status(403).json({ error: "Access Denied: Admin privileges required." });
    }

    const { userId } = req.params;
    const { socialOverride } = req.body; // Expecting true or false

    // 2. Find the target student and update them
    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: "Student not found." });
    }

    targetUser.socialOverride = socialOverride;
    await targetUser.save();

    res.json({ 
      success: true, 
      message: `Social media access ${socialOverride ? 'granted to' : 'revoked from'} ${targetUser.Name || 'student'}.`
    });

  } catch (error) {
    console.error("Error updating social override:", error);
    res.status(500).json({ error: "Server error while updating privileges." });
  }
});


module.exports = router;
