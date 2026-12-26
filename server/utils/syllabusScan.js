// Reads photos (or a PDF) of a contents page and returns the chapters and topics as an outline
const axios = require("axios");
const { SyllabusError, cleanTitle } = require("./syllabusTree");

const MODEL = "gemini-3.5-flash-lite";
const API = process.env.GEMINI_API_URL || "https://generativelanguage.googleapis.com/v1beta";
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"];
const MAX_FILES = 8;
const PER_HOUR = 15;

const COLUMNS = ["subject", "chapter", "topic", "subTopic", "subSubTopic"];
const SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: Object.fromEntries(COLUMNS.map((c) => [c, { type: "STRING" }])),
    required: ["subject", "chapter"],
    propertyOrdering: COLUMNS,
  },
};

const PROMPT = `These are photos of a textbook's contents page or of a syllabus. List everything a student has to study, in reading order.
- One row for each chapter, with topic left empty, followed by one row for each topic under it. Repeat the subject and chapter on every row. Use subTopic and subSubTopic only when the page goes that deep.
- Keep the numbering that is part of a title, such as "3.1 Introduction".
- Keep the language and spelling of the page.
- Leave out page numbers, authors, publishers, prefaces, answers and the index.
- If the subject is not written on the page, name it from what the chapters are about.
- If the photos show no syllabus, return an empty list.`;

// Each scan costs money, so one person can only do so many
const recent = new Map();
const countScan = (userId) => {
  const hourAgo = Date.now() - 60 * 60 * 1000;
  const mine = (recent.get(userId) || []).filter((t) => t > hourAgo);
  if (mine.length >= PER_HOUR) throw new SyllabusError("That's a lot of photos for one hour. Please try again a little later.", 429);
  recent.set(userId, [...mine, Date.now()]);
};

// Rows of [subject, chapter, topic, ...] -> outline. A row repeats the levels above it.
const rowsToOutline = (rows) => {
  const outline = [];
  rows.forEach((cells) => {
    let list = outline;
    for (const cell of cells) {
      const title = cleanTitle(cell);
      if (!title) break;
      let item = list.find((i) => i.title.toLowerCase() === title.toLowerCase());
      if (!item) {
        item = { title, children: [] };
        list.push(item);
      }
      list = item.children;
    }
  });
  return outline;
};

const readPhotos = async (userId, files) => {
  if (!process.env.GEMINI_API_KEY) throw new SyllabusError("Reading photos is not switched on yet. Please use Excel or type the topics.", 503);
  if (!Array.isArray(files) || !files.length) throw new SyllabusError("Please add at least one photo.");
  if (files.length > MAX_FILES) throw new SyllabusError(`Please add up to ${MAX_FILES} photos at a time.`);
  if (files.some((f) => !TYPES.includes(f?.mimeType) || typeof f?.data !== "string" || !f.data)) {
    throw new SyllabusError("Please use photos (JPG, PNG, WebP, HEIC) or a PDF.");
  }
  countScan(String(userId));

  let rows = [];
  try {
    const { data } = await axios.post(`${API}/models/${MODEL}:generateContent`, {
      contents: [{
        role: "user",
        parts: [{ text: PROMPT }, ...files.map((f) => ({ inlineData: { mimeType: f.mimeType, data: f.data } }))],
      }],
      generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA },
    }, { headers: { "x-goog-api-key": process.env.GEMINI_API_KEY }, timeout: 120000, maxBodyLength: Infinity });
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) rows = parsed;
  } catch (err) {
    console.error("[Syllabus] Photo reading failed:", err.response?.data?.error?.message || err.message);
    throw new SyllabusError("We couldn't read these photos. Please try again with clearer ones, or fewer at a time.", 502);
  }
  const outline = rowsToOutline(rows.map((r) => COLUMNS.map((c) => r?.[c])));
  if (!outline.length) throw new SyllabusError("We couldn't find any chapters in these photos. Please try a clearer photo of the contents page.", 422);
  return outline;
};

module.exports = { readPhotos, rowsToOutline };
