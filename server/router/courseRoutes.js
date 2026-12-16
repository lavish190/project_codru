const express = require("express");
const CourseEnrollment = require("../models/courseEnrollmentSchema");
const User = require("../models/userSchema");
const authenticate = require("../middleware/authenticate"); // Double check this path!
const router = express.Router();

// ==========================================
// 1. GET ALL COURSES FOR A SPECIFIC STUDENT
// ==========================================
router.get("/my-courses", authenticate, async (req, res) => {
  try {
    let targetUserId = req.user._id;
    

    if (req.query.username && req.user.role === 'Teacher') {
      const student = await User.findOne({ username: req.query.username });
      if (!student) return res.status(404).json({ error: "Student not found" });
      targetUserId = student._id;
    }

    const courses = await CourseEnrollment.find({ studentId: targetUserId })
      .populate("teacherId", "name photo username")
      .sort({ updatedAt: -1 });

    res.status(200).json(courses);
  } catch (err) {
    console.error("Fetch Courses Error:", err);
    res.status(500).json({ error: "Failed to fetch courses" });
  }
});

// ==========================================
// 2. TEACHER: ENROLL A STUDENT IN A NEW COURSE
// ==========================================
router.post("/enroll-course", authenticate, async (req, res) => {
  try {
    // 🚨 FIXED: Capital 'Teacher'
    if (req.user.role !== 'Teacher' && !req.user.isAdmin) {
      return res.status(403).json({ error: "Unauthorized access" });
    }

    const { studentUsername, courseName, level, projectName } = req.body;

    const student = await User.findOne({ username: studentUsername });
    if (!student) return res.status(404).json({ error: "Student not found" });

    const newEnrollment = new CourseEnrollment({
      studentId: student._id,
      teacherId: req.user._id, 
      courseName,
      level: level || "Level 1",
      projectName: projectName || "Brainstorming Phase..."
    });

    await newEnrollment.save();
    res.status(201).json({ message: "Student enrolled successfully!", course: newEnrollment });
  } catch (err) {
    console.error("Enrollment Error:", err);
    res.status(500).json({ error: "Failed to enroll student" });
  }
});

// ==========================================
// 3. TEACHER: UPDATE COURSE DETAILS
// ==========================================
router.put("/course/:courseId", authenticate, async (req, res) => {
  try {
    const { courseId } = req.params;
    let { currentMilestone, mentorNote, projectName, status, portfolio, resources, endDate, studentAcceptedGraduation } = req.body;

    const course = await CourseEnrollment.findById(courseId).select("studentId teacherId status");
    if (!course) return res.status(404).json({ error: "Course not found" });

    const me = String(req.user._id);
    const isCourseTeacher = course.teacherId && String(course.teacherId) === me;
    const isCourseStudent = course.studentId && String(course.studentId) === me;

    if (!req.user.isAdmin && !isCourseTeacher) {
      if (!isCourseStudent) {
        return res.status(403).json({ error: "You can only update your own courses." });
      }
      // Students may add to their project gallery and answer a graduation.
      // Declining a graduation sends the course back to "active"; nothing else.
      const decliningGraduation = status === "active" && course.status === "graduated";
      currentMilestone = mentorNote = projectName = resources = undefined;
      if (!decliningGraduation) { status = undefined; endDate = undefined; }
    }

    const updatedCourse = await CourseEnrollment.findByIdAndUpdate(
      courseId,
      {
        $set: {
          ...(currentMilestone && { currentMilestone }),
          ...(mentorNote && { mentorNote }),
          ...(projectName && { projectName }),
          ...(status && { status }),
          ...(portfolio && { portfolio }),
          ...(resources && { resources }),
          ...(endDate !== undefined && { endDate }),
          ...(studentAcceptedGraduation !== undefined && { studentAcceptedGraduation })
        }
      },
      { new: true } 
    );

    if (!updatedCourse) return res.status(404).json({ error: "Course not found" });

    res.status(200).json({ message: "Course updated!", course: updatedCourse });
  } catch (err) {
    console.error("Update Course Error:", err);
    res.status(500).json({ error: "Failed to update course" });
  }
});

// 🚨 CRITICAL FIX: You MUST export the router so app.js can use it!
module.exports = router;