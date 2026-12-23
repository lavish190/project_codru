const express = require("express");
const router = express.Router();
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
            .populate('assignedTo', 'name username photo');
        res.status(200).json(leads);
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

router.delete('/leads/:id', staffOnly, async (req, res) => {
    try {
        await Lead.findByIdAndDelete(req.params.id);
        res.status(200).json({ message: "Lead deleted" });
    } catch (error) { res.status(500).json({ error: "Failed" }); }
});

router.put('/leads/:id', staffOnly, async (req, res) => {
    try {
        // Tracking fields are maintained by the server; a stale edit form must not overwrite them
        const { brochureViewCount, lastBrochureViewAt, planLeadIds, plansRequested, sources, followUpStatus, ...updates } = req.body;
        const lead = await Lead.findByIdAndUpdate(req.params.id, updates, { returnDocument: 'after' })
                               .populate('assignedTo', 'name username photo');
        res.status(200).json(lead);
    } catch (error) { res.status(500).json({ error: "Failed" }); }
});

module.exports = router;