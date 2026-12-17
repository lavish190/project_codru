const express = require("express");
const router = express.Router();
const authenticate = require("../middleware/authenticate");
const { requireAdmin } = require("../middleware/requireRole");
const Syllabus = require("../models/syllabusSchema"); // Make sure path is correct

// Demo data only: wipes the Class 11 Science syllabus. Admins only, and only when
// ALLOW_SEED_ROUTES=true is set on the server (SEED1).
router.post("/seed/syllabus", authenticate, requireAdmin, async (req, res) => {
  if (process.env.ALLOW_SEED_ROUTES !== "true") {
    return res.status(403).json({ error: "Seeding is turned off on this server." });
  }
  try {
    // 1. Clear out any old test data
    await Syllabus.deleteMany({ classSemester: "Class 11 Science" });

    // 2. Build the 5-Level Deep Syllabus
    const newSyllabus = new Syllabus({
      classSemester: "Class 11 Science",
      subjects: [
        {
          title: "Biology",
          chapters: [
            {
              title: "Human Physiology",
              topics: [
                {
                  title: "Neural Control and Coordination",
                  subtopics: [
                    {
                      title: "Central Nervous System",
                      subSubtopics: [
                        { title: "Cerebrum" },
                        { title: "Medulla Oblongata" } // Level 5!
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        },
        {
          title: "Physics",
          chapters: [
            {
              title: "Kinematics",
              topics: [
                {
                  title: "Motion in a Straight Line",
                  subtopics: [
                    { title: "Average Velocity and Speed" },
                    { title: "Acceleration" }
                  ]
                }
              ]
            }
          ]
        }
      ]
    });

    await newSyllabus.save();
    res.status(201).json({ message: "Class 11 Science Syllabus Seeded Successfully!", data: newSyllabus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;