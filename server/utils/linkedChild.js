const Admission = require("../models/Admission");
const User = require("../models/userSchema");

// The child linked to this parent through the admission (the only link there is), or null
const findLinkedChild = async (parentId) => {
  const admission = await Admission.findOne({
    parent: parentId,
    "stage5_Confirmation.studentUser": { $ne: null },
  })
    .select("stage5_Confirmation.studentUser stage4_ClassesBegin.scheduledClasses admissionStage")
    .lean();
  const childId = admission?.stage5_Confirmation?.studentUser;
  if (!childId) return null;
  const child = await User.findById(childId)
    .select("name username photo classSemester schoolCollege assignedTeacher tasks")
    .lean();
  return child ? { admission, child } : null;
};

module.exports = { findLinkedChild };
