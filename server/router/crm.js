const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");
const User = require("../models/userSchema");
const Lead = require('../models/Lead');
const Task = require('../models/Task');
const authenticate = require('../middleware/authenticate');
const { requireAdmin, requireStaff, isStaff } = require('../middleware/requireRole');

// CRM leads and tasks are for the CuTe team only
const staffOnly = [authenticate, requireStaff];

// A task can be changed by staff, or by a person it is assigned to
const canTouchTask = async (req, res) => {
    const task = await Task.findById(req.params.id).select('assignedTo');
    if (!task) { res.status(404).json({ error: "Task not found." }); return null; }
    const mine = (task.assignedTo || []).some(id => String(id) === String(req.user._id));
    if (!isStaff(req.user) && !mine) { res.status(403).json({ error: "Access denied." }); return null; }
    return task;
};
const { normalizePhone, phoneVariants } = require('../utils/phone');
const Message = require('../models/Message');
const multer = require("multer");
const {
    MESSAGES, TOPICS, TOPIC_MINUTES, MEETING_TITLES, cleanFirstName, isClassSlug, getTemplateStates, sendLeadDetails,
    getDetailsPdfInfo, isPdf, replaceDetailsPdf
} = require('../utils/leadDetails');
const { MeetingError, meetingTimeText, readMeeting, sendWithMeeting, showMeetings, clashesAt } = require('../utils/leadMeeting');
const { markDiscoveryCallBooked } = require('../utils/leadSync');
const { hiddenTestAccountIds } = require("../utils/testAccounts");

// Toggle CuTe Team Status
router.put('/user/toggle-team/:username', authenticate, requireAdmin, async (req, res) => {
    try {
        const user = await User.findOne({ username: req.params.username });
        if (!user) return res.status(404).json({ error: "User not found" });

        user.isCuTeTeam = !user.isCuTeTeam;
        await user.save();

        res.status(200).json({ 
            message: `${user.username} is ${user.isCuTeTeam ? 'now' : 'no longer'} on the team!`,
            isCuTeTeam: user.isCuTeTeam 
        });
    } catch (error) {
        res.status(500).json({ error: "Server error" });
    }
});

// Fetch all CuTe Team Members
router.get('/team', authenticate, async (req, res) => {
    try {
        const team = await User.find({ isCuTeTeam: true }).select('name username photo _id');
        res.status(200).json(team);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch team members." });
    }
});

// ==========================================
// GET: FETCH LEADS (SECURED FOR STAFF ONLY)
// ==========================================
router.get('/leads', authenticate, async (req, res) => { // 🚨 Added authenticate
    try {
        // 🚨 SECURITY: Block normal students/parents from fetching CRM leads!
        if (!req.user.isAdmin && !req.user.isCuTeTeam) {
            return res.status(403).json({ error: "Access denied. Staff only." });
        }

        const leads = await Lead.find({ hidden: { $ne: true } })
            .sort({ createdAt: -1 })
            .populate('assignedTo', 'name username photo')
            .lean();

        // Did the details PDF reach the parent? (WhatsApp tells us through the webhook)
        const waIds = leads.map((l) => l.details?.waId).filter(Boolean);
        if (waIds.length) {
            const messages = await Message.find({ wa_id: { $in: waIds } }).select('wa_id status errorMessage').lean();
            const byId = new Map(messages.map((m) => [m.wa_id, m]));
            for (const lead of leads) {
                const message = byId.get(lead.details?.waId);
                if (message) Object.assign(lead.details, { status: message.status, error: message.errorMessage });
            }
        }
        res.status(200).json(await showMeetings(leads));
    } catch (error) {
        console.error("🚨 KANBAN LEADS CRASH:", error); 
        res.status(500).json({ error: "Failed to fetch leads." });
    }
});


// ==========================================
// PUT: REORDER TASKS
// ==========================================
router.put('/tasks/reorder', staffOnly, async (req, res) => {
    try {
        const { taskIds } = req.body; // Array of IDs in the new order
        if (!Array.isArray(taskIds)) return res.status(400).json({ error: "taskIds must be a list." });
        
        // Update the sortOrder field for each task concurrently
        const updatePromises = taskIds.map((id, index) => 
            Task.findByIdAndUpdate(id, { $set: { sortOrder: index } })
        );
        
        await Promise.all(updatePromises);
        res.status(200).json({ message: "Tasks reordered" });
    } catch (error) {
        console.error("Task Reorder Error:", error);
        res.status(500).json({ error: "Failed to reorder tasks." });
    }
});

// ==========================================
// PUT: EDIT EXISTING TASK
// ==========================================
router.put('/tasks/:id', authenticate, async (req, res) => { // 🚨 Added authenticate middleware
    try {
        if (!(await canTouchTask(req, res))) return;
        // 🚨 Added assignedTo and leadId to the destructuring
        const { title, description, dueDate, priority, assignedTo, leadId } = req.body;
        
        const updatedTask = await Task.findByIdAndUpdate(
            req.params.id,
            { 
                $set: { 
                    title, 
                    description, 
                    dueDate, 
                    priority,
                    assignedTo, // 🚨 Now team members will actually save!
                    leadId      // 🚨 Now linked leads will actually save!
                } 
            }, 
            { returnDocument: 'after' }
        ).populate('leadId', 'name phoneNumber').populate('assignedTo', 'name username photo');

        res.status(200).json(updatedTask);
    } catch (error) {
        console.error("Task Edit Error:", error);
        res.status(500).json({ error: "Failed to edit task." });
    }
});

// ==========================================
// GET: FETCH TASKS (SMART ROUTE)
// ==========================================
router.get('/tasks', authenticate, async (req, res) => {
    try {
        // Default: Only show tasks where the logged-in user is in the assignedTo array
        let dbQuery = { assignedTo: req.user._id }; 

        // 🚨 THE MAGIC: If the CRM asks for all tasks, AND the user is Staff...
        if (req.query.scope === 'all' && (req.user.isAdmin || req.user.isCuTeTeam)) {
            dbQuery = {}; // Erase the filter, fetch the whole database!
            // ...except tasks given to demo accounts
            const testIds = await hiddenTestAccountIds(req.user);
            if (testIds.length) dbQuery.assignedTo = { $nin: testIds };
        }

        const tasks = await Task.find(dbQuery)
            .sort({ sortOrder: 1, dueDate: 1 })
            .populate('leadId', 'name phoneNumber')
            .populate('assignedTo', 'name username photo');
            
        res.status(200).json(tasks);
    } catch (error) {
        console.error("🚨 TASKS CRASH:", error); 
        res.status(500).json({ error: "Failed to fetch tasks." });
    }
});

// ==========================================
// PUT: TOGGLE TASK STATUS
// ==========================================
router.put('/tasks/:id/status', authenticate, async (req, res) => {
    try {
        if (!(await canTouchTask(req, res))) return;
        const { status } = req.body;
        const updatedTask = await Task.findByIdAndUpdate(
            req.params.id,
            { $set: { status: status } },
            { returnDocument: 'after' }
        );
        res.status(200).json(updatedTask);
    } catch (error) {
        res.status(500).json({ error: "Failed to update task." });
    }
});

// ==========================================
// DELETE: REMOVE A TASK
// ==========================================
router.delete('/tasks/:id', staffOnly, async (req, res) => {
    try {
        await Task.findByIdAndDelete(req.params.id);
        res.status(200).json({ message: "Task deleted successfully" });
    } catch (error) {
        res.status(500).json({ error: "Failed to delete task." });
    }
});

// ==========================================
// POST: MANUAL LEAD CREATION
// ==========================================
router.post('/leads/manual', staffOnly, async (req, res) => {
    try {
        const { name, phoneNumber, status, description, assignedStaff } = req.body;
        const cleanNum = normalizePhone(phoneNumber);
        if (!cleanNum) return res.status(400).json({ error: "Please enter a valid phone number." });

        // W7: one lead per person; a number saved with or without +91 is the same lead
        const existing = await Lead.findOne({ phoneNumber: { $in: phoneVariants(cleanNum) } }).sort({ createdAt: 1 });
        if (existing) {
            return res.status(409).json({ error: `A lead with this number already exists: ${existing.name || existing.phoneNumber}.`, lead: existing });
        }
        
        // 🚨 NEW: Look up the Users by username to get their IDs
        let assignedUserIds = [];
        if (assignedStaff && assignedStaff.length > 0) {
            const users = await User.find({ username: { $in: assignedStaff } });
            assignedUserIds = users.map(u => u._id);
        }
        
        const newLead = await Lead.create({
            name: name || cleanNum,
            phoneNumber: cleanNum,
            status: status || 'New',
            description: description || "",
            contactId: `manual_${Date.now()}`,
            sources: ['manual'],
            assignedTo: assignedUserIds // 🚨 Save it to the database!
        });
        
        res.status(201).json(newLead);
    } catch (error) {
        console.error("Manual Lead Error:", error);
        res.status(500).json({ error: "Failed to create lead." });
    }
});

// ==========================================
// SEND THE DETAILS AND FEES PDF ON WHATSAPP
// ==========================================
router.get('/lead-details', staffOnly, async (req, res) => {
    const states = await getTemplateStates();
    res.status(200).json({
        senderName: /^cute$/i.test(req.user.name || '') ? '' : cleanFirstName(req.user.name), // the shared company account has no first name
        messages: Object.entries(MESSAGES).map(([lang, m]) => ({
            lang, topic: m.topic, topicLabel: TOPICS[m.topic], minutes: TOPIC_MINUTES[m.topic], timed: !!m.timed, noPdf: !!m.noPdf, label: m.label, anyClass: m.anyClass, templateName: m.templateName, ...states[lang]
        }))
    });
});

router.get('/lead-details/pdf', staffOnly, async (req, res) => {
    try {
        res.status(200).json(await getDetailsPdfInfo());
    } catch (error) { res.status(500).json({ error: "Failed" }); }
});

const pdfUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single("pdf"); // MongoDB keeps at most 16 MB in one record
router.put('/lead-details/pdf', staffOnly, (req, res) => {
    pdfUpload(req, res, async (uploadError) => {
        if (uploadError?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "This PDF is over 10 MB. Please make it smaller." });
        if (uploadError || !req.file || !isPdf(req.file.buffer)) return res.status(400).json({ error: "Please choose a PDF file." });
        try {
            await replaceDetailsPdf(req.file.buffer, req.user.name || req.user.username || "");
            res.status(200).json(await getDetailsPdfInfo());
        } catch (error) {
            console.error("Details PDF upload error:", error.message);
            res.status(500).json({ error: "Couldn't save the PDF. Please try again." });
        }
    });
});

// What else is on the calendar at a time the team is about to offer
router.get('/leads/:id/meeting-clashes', staffOnly, async (req, res) => {
    try {
        const lead = mongoose.isValidObjectId(req.params.id) ? await Lead.findById(req.params.id).select('meeting').lean() : null;
        res.status(200).json({ clashes: await clashesAt({ at: req.query.at, minutes: Number(req.query.minutes), lead }) });
    } catch (error) { res.status(500).json({ error: "Failed" }); }
});

router.post('/leads/:id/send-details', staffOnly, async (req, res) => {
    try {
        const { lang, classSlug = "" } = req.body;
        const firstName = cleanFirstName(req.body.firstName);
        if (!Object.hasOwn(MESSAGES, lang)) return res.status(400).json({ error: "Please choose a language." });
        if (!/\p{L}/u.test(firstName)) return res.status(400).json({ error: "Please enter the parent's first name." });
        const senderName = cleanFirstName(req.body.senderName);
        if (!/\p{L}/u.test(senderName)) return res.status(400).json({ error: "Please enter your first name." });
        if (classSlug !== "" && !isClassSlug(classSlug)) return res.status(400).json({ error: "Please choose a class from the list." });
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Lead not found." });

        const { topic, timed } = MESSAGES[lang];
        const meeting = timed ? await readMeeting(req.body.meeting) : null;

        const lead = await Lead.findById(req.params.id).lean();
        if (!lead) return res.status(404).json({ error: "Lead not found." });
        const to = normalizePhone(lead.phoneNumber);
        if (!/^[1-9]\d{7,14}$/.test(to)) return res.status(400).json({ error: "This lead's phone number doesn't look right." });

        const state = (await getTemplateStates())[lang];
        if (!["APPROVED", "UNKNOWN"].includes(state.status)) {
            return res.status(409).json({ error: "WhatsApp hasn't approved this message yet." });
        }

        // Claimed first, so a double click or two people can't send it twice
        const sentAt = new Date();
        const claimed = await Lead.updateOne(
            { _id: lead._id, $or: [{ "details.sentAt": null }, { "details.sentAt": { $lt: new Date(sentAt - 60 * 1000) } }] },
            { $set: { "details.sentAt": sentAt } }
        );
        if (!claimed.modifiedCount) return res.status(409).json({ error: "This was sent less than a minute ago." });

        let sent, savedMeeting, warning;
        const sendNow = (forMeeting) => sendLeadDetails({ app: req.app, to, lang, state, firstName, senderName, classSlug, contactName: lead.name, meeting: forMeeting });
        try {
            if (meeting) {
                ({ sent, meeting: savedMeeting, warning } = await sendWithMeeting({
                    app: req.app, lead, topic, meeting, user: req.user,
                    title: `${MEETING_TITLES[topic]}: ${firstName}`,
                    send: (link) => sendNow({ when: meetingTimeText(meeting.date, meeting.timeZone), link })
                }));
            } else {
                sent = await sendNow();
            }
        } catch (error) {
            await Lead.updateOne({ _id: lead._id }, lead.details ? { $set: { details: lead.details } } : { $unset: { details: 1 } });
            throw error;
        }

        const details = { sentAt, sentBy: senderName, waId: sent.wa_id, lang, classSlug };
        await Lead.updateOne({ _id: lead._id }, { $set: { details, ...(savedMeeting ? { meeting: savedMeeting } : {}) } });
        // Like a call booked on the website: the lead moves on and automatic follow-ups stop
        if (meeting) await markDiscoveryCallBooked({ phone: to, date: meeting.date, what: MEETING_TITLES[topic] }).catch((err) => console.error("Lead stage update failed:", err.message));
        const fresh = meeting ? (await showMeetings([await Lead.findById(lead._id).select('status followUpStatus meeting').lean()]))[0] : {};
        res.status(200).json({
            details: { ...details, status: "sent" },
            ...(meeting ? { meeting: fresh.meeting, leadStatus: fresh.status, followUpStatus: fresh.followUpStatus, warning } : {})
        });
    } catch (error) {
        if (error instanceof MeetingError) return res.status(error.status).json({ error: error.message });
        const metaError = error.response?.data?.error;
        console.error("Send Details Error:", metaError || error.message);
        const reason = metaError?.error_data?.details || metaError?.message;
        res.status(500).json({ error: reason ? `WhatsApp didn't accept it: ${reason}` : "Couldn't send it. Please try again." });
    }
});

router.delete('/leads/:id', staffOnly, async (req, res) => {
    try {
        await Lead.findByIdAndDelete(req.params.id);
        res.status(200).json({ message: "Lead deleted" });
    } catch (error) { res.status(500).json({ error: "Failed" }); }
});

router.put('/leads/:id', staffOnly, async (req, res) => {
    try {
        // Tracking fields are maintained by the server; a stale edit form must not overwrite them
        const { brochureViewCount, lastBrochureViewAt, planLeadIds, plansRequested, sources, followUpStatus, details, meeting, ...updates } = req.body;
        if (updates.phoneNumber !== undefined) {
            updates.phoneNumber = normalizePhone(updates.phoneNumber); // typed with + or spaces, saved as digits
            if (!updates.phoneNumber) return res.status(400).json({ error: "Please enter a valid phone number." });
        }
        const lead = await Lead.findByIdAndUpdate(req.params.id, updates, { returnDocument: 'after' })
                               .populate('assignedTo', 'name username photo');
        res.status(200).json(lead);
    } catch (error) { res.status(500).json({ error: "Failed" }); }
});

module.exports = router;