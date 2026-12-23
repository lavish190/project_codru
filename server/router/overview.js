const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/authenticate');

const User = require('../models/userSchema');
const Task = require('../models/Task'); 
const Lead = require('../models/Lead'); 
const ConnectionRequest = require('../models/connectionRequestSchema'); 
const Event = require('../models/eventSchema'); 
const Post = require('../models/postSchema'); 
const { UserNode } = require('../models/syllabusNodeSchema');
const { summariseSyllabus, SUMMARY_FIELDS } = require('../utils/syllabusSummary');

// const CourseEnrollment = require('../models/courseEnrollmentSchema'); // Uncomment if active

router.get('/dashboard-overview', authenticate, async (req, res) => {
    try {
        const userId = req.userId || req.user._id;
        const username = req.user.username;
        const baseRole = req.user.role ? req.user.role.toLowerCase() : (req.user.Role ? req.user.Role.toLowerCase() : 'user');
        const isAdmin = req.user.isAdmin === true; 
        
        // DERIVED ROLES ENGINE
        const userRoles = [baseRole];
        if (isAdmin) userRoles.push('admin');
        if (req.user.isCuTeTeam) userRoles.push('cute_team');
        if (baseRole === 'teacher' && req.user.isVerifiedStaff) userRoles.push('verified_teacher');
        if (baseRole === 'parent' && req.user.isVerifiedParent) userRoles.push('verified_parent');

        const hasRole = (allowedRoles) => allowedRoles.some(r => userRoles.includes(r));

        let responseData = {};
        const dataPromises = [];

        // ==========================================
        // 1. TASKS (Admins, CuTe Team, Verified Teachers)
        // ==========================================
        if (hasRole(['admin', 'cute_team', 'verified_teacher'])) {
            dataPromises.push((async () => {
                
                // 1. Fetch ALL Active/Pending Tasks (NO LIMIT)
                const activeTasks = await Task.find({ 
                    assignedTo: userId, 
                    status: { $ne: 'Completed' } 
                }).sort({ dueDate: 1 }); 

                // 2. Fetch the 15 most recently Completed Tasks
                // (This keeps your "Completed" section populated without lagging the dashboard)
                const completedTasks = await Task.find({
                    assignedTo: userId,
                    status: 'Completed'
                }).sort({ updatedAt: -1 }).limit(15); 

                // Combine them
                const allTasks = [...activeTasks, ...completedTasks];
                
                // Send all necessary fields to the widget (Including dueDate for sorting!)
                responseData.tasks = allTasks.map(t => ({ 
                    _id: t._id, 
                    title: t.title, 
                    description: t.description, 
                    priority: t.priority || 'Medium', 
                    status: t.status,
                    dueDate: t.dueDate 
                }));
            })());
        }

        // ==========================================
        // 2. CUTE TEAM PIPELINE (Team Members & Admins)
        // ==========================================
        if (hasRole(['admin', 'cute_team'])) {
            dataPromises.push((async () => {
                // Fetch the actual active leads instead of just counting them!
                const activeLeads = await Lead.find({ 
                    assignedTo: userId, 
                    hidden: { $ne: true },
                    status: { $nin: ['Converted', 'Lost'] } 
                }).sort({ createdAt: -1 }); // Newest first

                // Send the crucial data to the widget
                responseData.team_pipeline = activeLeads.map(l => ({
                    _id: l._id,
                    name: l.name,
                    status: l.status || 'New',
                    phoneNumber: l.phoneNumber,
                    date: l.createdAt,
                    description: l.description
                }));
            })());
        }

        // 3. AUDIT LOG (SAFE DATE PARSING)
        if (hasRole(['admin'])) {
            dataPromises.push((async () => {
                const users = await User.find({}, "username notifications").lean();
                let platformLogs = [];
                
                users.forEach(u => {
                    if (!u.notifications) return;
                    u.notifications.forEach(notif => {
                        // 🚨 FIX: Ensure date is valid, or fallback to current time
                        const safeDate = notif.date ? new Date(notif.date) : new Date();
                        if (!isNaN(safeDate.getTime())) {
                            platformLogs.push({
                                user: notif.triggeredBy || "System", 
                                action: notif.message,               
                                timeObj: safeDate                    
                            });
                        }
                    });
                });

                platformLogs.sort((a, b) => b.timeObj - a.timeObj);
                
                responseData.audit_log = platformLogs.slice(0, 10).map(log => {
                    const diffMins = Math.floor((new Date() - log.timeObj) / 60000);
                    let timeStr = diffMins < 60 ? `${Math.max(diffMins, 1)}m` : 
                                  diffMins < 1440 ? `${Math.floor(diffMins/60)}h` : 
                                  `${Math.floor(diffMins/1440)}d`;
                    return { user: log.user, action: log.action, time: timeStr };
                });
            })());
        }

        // 4. SYLLABUS, ACTIVE PROJECT & LAST PLANET (Students)
        if (hasRole(['student'])) {
            dataPromises.push((async () => {
                
                // ... (Keep your existing Syllabus and skill_track logic here) ...

                // 🚨 NEW: LAST PLANET LOGIC
                const userTasks = req.user.tasks || [];
                // Get the last item in the array (the most recent planet)
                const lastTask = userTasks.length > 0 ? userTasks[userTasks.length - 1] : null;
                
                responseData.last_planet = lastTask ? {
                    planet: lastTask.week,
                    question: lastTask.question,
                    answer: lastTask.answer,
                    link: lastTask.link
                } : null;

            })());
        }

        // 4. SYLLABUS & ACTIVE PROJECT
        if (hasRole(['student'])) {
            dataPromises.push((async () => {
                // A. COURSE PROGRESS, read from the Syllabus Tracker (same numbers as the tracker page)
                try {
                    const nodes = await UserNode.find({ username }).select(SUMMARY_FIELDS).lean();
                    responseData.syllabus = { mode: 'student', courses: summariseSyllabus(nodes) };
                } catch (e) {
                    console.error("Syllabus tracking failed:", e);
                    responseData.syllabus = { mode: 'student', courses: [] };
                }

                // B. PROJECT ROADMAP
                // Fallback logic until CourseEnrollment is fully active
                const completedTasks = req.user.tasks ? req.user.tasks.length : 0;
                if (completedTasks > 0) {
                    responseData.skill_track = {
                        courseName: "Skill Track",
                        projectName: "Planetary Path",
                        currentStage: Math.min(completedTasks, 4)
                    };
                } else {
                    responseData.skill_track = null;
                }
            })());
        }

        // 4b. CLASS INSIGHTS (Teachers): their students and the doubts they marked in the Syllabus Tracker
        if (hasRole(['teacher'])) {
            dataPromises.push((async () => {
                try {
                    // Same roster as the My Students page (/my-students)
                    const students = await User.find({
                        $or: [{ role: 'Student' }, { role: 'student' }, { Role: 'Student' }, { Role: 'student' }],
                        assignedTeacher: username,
                    }).select('name username photo').lean();
                    const usernames = students.map((st) => st.username);
                    const doubtNodes = usernames.length
                        ? await UserNode.find({ username: { $in: usernames }, $or: [{ hasDoubt: true }, { status: 'completed_with_doubt' }] })
                            .select('username course title parentId').lean()
                        : [];
                    // Name each doubt with its subject (the top node), like the tracker does
                    const parentIds = [...new Set(doubtNodes.map((n) => String(n.parentId)).filter((id) => id !== 'null'))];
                    const ancestors = new Map();
                    let frontier = parentIds;
                    for (let depth = 0; depth < 8 && frontier.length; depth++) {
                        const found = await UserNode.find({ _id: { $in: frontier } }).select('title parentId').lean();
                        found.forEach((n) => ancestors.set(String(n._id), n));
                        frontier = found.map((n) => n.parentId && String(n.parentId)).filter((id) => id && !ancestors.has(id));
                    }
                    const subjectOf = (n) => {
                        let cur = n;
                        for (let i = 0; i < 20 && cur.parentId && ancestors.has(String(cur.parentId)); i++) cur = ancestors.get(String(cur.parentId));
                        return cur === n ? '' : cur.title;
                    };
                    const nameOf = new Map(students.map((st) => [st.username, st.name || st.username]));
                    const byTopic = new Map();
                    doubtNodes.forEach((n) => {
                        const subject = subjectOf(n);
                        const key = `${subject}::${n.title}`;
                        if (!byTopic.has(key)) byTopic.set(key, { title: n.title, subject, students: new Set() });
                        byTopic.get(key).students.add(nameOf.get(n.username) || n.username);
                    });
                    const doubts = [...byTopic.values()]
                        .map((d) => ({ title: d.title, subject: d.subject, count: d.students.size, students: [...d.students].slice(0, 3) }))
                        .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title))
                        .slice(0, 12);
                    responseData.syllabus = {
                        mode: 'teacher',
                        students: students.map((st) => ({ username: st.username, name: st.name || st.username, photo: st.photo || '' })),
                        doubts,
                    };
                } catch (e) {
                    console.error("Class insights failed:", e);
                    responseData.syllabus = { mode: 'teacher', students: [], doubts: [] };
                }
            })());
        }

        // 5. EXPERT CONNECT
        if (hasRole(['verified_parent'])) {
            dataPromises.push((async () => {
                const connections = await ConnectionRequest.find({
                    $or: [{ sender: userId }, { receiver: userId }],
                    status: "accepted"
                }).populate("sender receiver", "name username role specialty");

                responseData.expert_connect = connections.map(conn => {
                    const isSender = conn.sender._id.toString() === userId.toString();
                    const expert = isSender ? conn.receiver : conn.sender;
                    return {
                        name: expert.name || expert.username,
                        subject: expert.specialty || "Educator",
                        status: 'online'
                    };
                }).slice(0, 4); 
            })());
        }


        // 7. POST STATS
        if (hasRole(['admin', 'cute_team', 'teacher', 'verified_teacher'])) {
            dataPromises.push((async () => {
                const userPosts = await Post.find({ userId: userId }).select("likes");
                const totalLikes = userPosts.reduce((acc, post) => acc + (post.likes || 0), 0);
                responseData.post_stats = { views: totalLikes.toString() };
            })());
        }

        await Promise.all(dataPromises);
        res.status(200).json(responseData);

    } catch (error) {
        console.error("Dashboard Overview Error:", error);
        res.status(500).json({ error: "Failed to assemble dashboard data." });
    }
});


// ==========================================
// ONE STUDENT'S COURSE PROGRESS (Overview syllabus card, teacher view)
// The student themself, their assigned teacher, admins and the CuTe team can see it.
// ==========================================
router.get('/dashboard-overview/syllabus/:username', authenticate, async (req, res) => {
    try {
        const target = String(req.params.username || '').trim();
        const student = await User.findOne({ username: target }).select('name username assignedTeacher').lean();
        if (!student) return res.status(404).json({ error: "Student not found." });
        const me = req.user;
        const allowed = me.username === student.username || me.isAdmin === true || me.isCuTeTeam === true ||
            (student.assignedTeacher && student.assignedTeacher === me.username);
        if (!allowed) return res.status(403).json({ error: "You can only see your own students." });
        const nodes = await UserNode.find({ username: student.username }).select(SUMMARY_FIELDS).lean();
        res.json({ student: { username: student.username, name: student.name || student.username }, courses: summariseSyllabus(nodes) });
    } catch (error) {
        console.error("Student syllabus summary failed:", error);
        res.status(500).json({ error: "Could not load this student's progress." });
    }
});

// ==========================================
// 🚨 NEW: SAVE DASHBOARD LAYOUT SIZE & ORDER
// ==========================================
router.put('/user/dashboard-layout', authenticate, async (req, res) => {
    try {
        const { layout } = req.body;
        
        // Use the ID from the authenticate middleware
        const userId = req.user._id; 

        // Update the user document
        const updatedUser = await User.findByIdAndUpdate(
            userId, 
            { $set: { dashboardLayout: layout } },
            { returnDocument: 'after' } // Returns the updated document
        );

        res.status(200).json({ message: "Layout persistent!", layout: updatedUser.dashboardLayout });
    } catch (error) {
        console.error("Persistence Error:", error);
        res.status(500).json({ error: "Failed to save to database." });
    }
});

module.exports = router;