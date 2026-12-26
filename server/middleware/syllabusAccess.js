const Admission = require("../models/Admission");
const { canManageStudent } = require("./requireRole");

/**
 * What `viewer` may do with the syllabuses of `owner` (needs _id, username, assignedTeacher).
 *   self:            everything
 *   admin:           everything except ticking for them
 *   their teacher:   see, edit, give, and clear a doubt
 *   their parent:    see (linked through the admission)
 *   everyone else:   nothing; a shared syllabus is opened by its link instead
 */
const syllabusAccess = async (viewer, owner) => {
  const self = viewer.username === owner.username;
  const manages = canManageStudent(viewer, owner);
  const parent = !self && !manages &&
    Boolean(await Admission.exists({ parent: viewer._id, "stage5_Confirmation.studentUser": owner._id }));
  return {
    self,
    view: self || manages || parent,
    edit: self || manages,
    tick: self,
    solve: self || manages,
    share: self || Boolean(viewer.isAdmin),
  };
};

module.exports = syllabusAccess;
