// ==========================================
// LIBRARY CONTENT THAT SHIPS WITH THE APP
// Each file in assets/syllabus-library is one syllabus. When the server starts, new files are
// added to the library, and a file with a higher "version" updates its syllabus without touching
// anyone's ticks. A syllabus that an admin changed or deleted in the app is left alone.
// ==========================================
const fs = require("fs/promises");
const path = require("path");
const { LibrarySyllabus, MasterNode } = require("../models/syllabusNodeSchema");
const { applyPlan, loadLibraryTree, isDuplicate } = require("./syllabusStore");
const { newId, buildTree, readOutline, planImport } = require("./syllabusTree");

const FOLDER = path.join(__dirname, "../assets/syllabus-library");

const readFiles = async () => {
  const names = (await fs.readdir(FOLDER)).filter((name) => name.endsWith(".json"));
  return Promise.all(names.map(async (name) => JSON.parse(await fs.readFile(path.join(FOLDER, name), "utf8"))));
};

const add = async ({ subjects, ...fields }) => {
  const library = { ...fields, _id: newId() };
  const empty = buildTree(library, [], [], true);
  await applyPlan(empty, planImport(empty, readOutline(subjects).outline).plan, { byApp: true });
  // Saved last, so a syllabus with only half its topics can never show up
  await LibrarySyllabus.create(library);
};

const update = async (library, { subjects, ...fields }) => {
  const tree = await loadLibraryTree(library);
  await applyPlan(tree, planImport(tree, readOutline(subjects).outline, { mode: "match" }).plan, { byApp: true });
  await LibrarySyllabus.updateOne({ _id: library._id }, { $set: fields });
};

// Topics an admin added before a library syllabus had its own record
const attachOldTopics = async () => {
  for (const name of await MasterNode.distinct("course", { syllabus: null })) {
    const library = await LibrarySyllabus.findOneAndUpdate(
      { name, listed: true }, { $setOnInsert: { editedAt: new Date() } }, { upsert: true, returnDocument: "after" },
    ).lean();
    await MasterNode.updateMany({ course: name, syllabus: null }, { $set: { syllabus: library._id } });
  }
};

const syncLibrary = async () => {
  try {
    await attachOldTopics();
    const saved = new Map((await LibrarySyllabus.find({ key: { $type: "string" } }).lean()).map((l) => [l.key, l]));
    let changed = 0;
    for (const file of await readFiles()) {
      const library = saved.get(file.key);
      if (library && (library.editedAt || library.version >= file.version)) continue;
      try {
        await (library ? update(library, file) : add(file));
        changed += 1;
      } catch (err) {
        if (!isDuplicate(err)) throw err;
        console.warn(`[Syllabus] "${file.name}" is not added: the library already has this name.`);
      }
    }
    if (changed) console.log(`[Syllabus] Library: ${changed} syllabuses added or updated.`);
  } catch (err) {
    console.error("[Syllabus] Could not update the library:", err.message);
  }
};

module.exports = { syncLibrary };
