// Downloadable resources on blog posts (worksheets, PDFs, checklists...).
// Files live in the company Google Drive folder "Blog Resources"; the website's
// download button goes through this server, so the Drive files never need public sharing.
const express = require("express");
const multer = require("multer");
const { Readable } = require("stream");
const { google } = require("googleapis");

const authenticate = require("../middleware/authenticate");
const { requireStaff } = require("../middleware/requireRole");
const Blog = require("../models/blogSchema");

const router = express.Router();

// Owner's "Blog Resources" folder (Dec 22 2026); env can point somewhere else later
const FOLDER_ID = process.env.GOOGLE_DRIVE_BLOG_RESOURCES_FOLDER_ID || "1FDE4R9pMrBYm2d97KEuPnldiqlXJsKrl";
const MAX_BYTES = 25 * 1024 * 1024;

// Formats a parent can open without special software
const ALLOWED_EXT = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|png|jpe?g|webp|zip|mp3)$/i;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (req, file, cb) => cb(null, ALLOWED_EXT.test(file.originalname || "")),
});

let driveClient = null;
const drive = () => {
  if (driveClient) return driveClient;
  if (!process.env.GOOGLE_CLIENT_EMAIL || !process.env.GOOGLE_PRIVATE_KEY) throw new Error("Google Drive is not set up on the server.");
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/drive"],
    subject: "admin@curiousteamlearning.com",
  });
  driveClient = google.drive({ version: "v3", auth });
  return driveClient;
};

const safeFileName = (name) =>
  String(name || "resource").replace(/[\r\n"\\/]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150) || "resource";

// Team uploads one file; the blog form keeps the returned record and saves it with the blog
router.post("/blogs/resources", authenticate, requireStaff, (req, res) => {
  upload.single("file")(req, res, async (err) => {
    if (err) {
      const tooBig = err.code === "LIMIT_FILE_SIZE";
      return res.status(400).json({ error: tooBig ? "Files can be up to 25 MB." : err.message });
    }
    if (!req.file) return res.status(400).json({ error: "Pick a PDF, Word, Excel, PowerPoint, image, ZIP or MP3 file." });
    try {
      const name = safeFileName(req.file.originalname);
      const created = await drive().files.create({
        requestBody: { name, parents: [FOLDER_ID] },
        media: { mimeType: req.file.mimetype || "application/octet-stream", body: Readable.from(req.file.buffer) },
        fields: "id, name, mimeType, size",
        supportsAllDrives: true,
      });
      res.status(201).json({
        fileId: created.data.id,
        fileName: created.data.name || name,
        label: name.replace(/\.[^.]+$/, ""),
        mimeType: created.data.mimeType || req.file.mimetype,
        size: Number(created.data.size || req.file.size) || 0,
      });
    } catch (e) {
      console.error("Blog resource upload error:", e.message);
      res.status(500).json({ error: "Could not save the file to Google Drive. Please try again." });
    }
  });
});

// Public download: only files attached to a live blog
router.get("/blogs/resources/:fileId/download", async (req, res) => {
  try {
    const fileId = String(req.params.fileId || "");
    if (!/^[\w-]{10,100}$/.test(fileId)) return res.status(404).send("Not found");

    const blog = await Blog.findOne({ "resources.fileId": fileId, status: { $ne: "scheduled" } }).select("resources").lean();
    const resource = blog && (blog.resources || []).find((r) => r.fileId === fileId);
    if (!resource) return res.status(404).send("Not found");

    const file = await drive().files.get(
      { fileId, alt: "media", supportsAllDrives: true },
      { responseType: "stream" }
    );
    const fileName = safeFileName(resource.fileName || resource.label);
    res.setHeader("Content-Type", resource.mimeType || "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName.replace(/[^\x20-\x7E]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    if (resource.size) res.setHeader("Content-Length", String(resource.size));
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("X-Robots-Tag", "noindex");

    Blog.updateOne({ _id: blog._id, "resources.fileId": fileId }, { $inc: { "resources.$.downloads": 1 } }).catch(() => {});

    file.data.on("error", () => res.destroy());
    file.data.pipe(res);
  } catch (e) {
    console.error("Blog resource download error:", e.message);
    if (!res.headersSent) res.status(404).send("This file is no longer available.");
  }
});

// Keep only the fields the server set at upload time (never trust a free-form list)
const cleanResources = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((r) => r && /^[\w-]{10,100}$/.test(String(r.fileId || "")))
    .slice(0, 10)
    .map((r) => ({
      fileId: String(r.fileId),
      fileName: safeFileName(r.fileName),
      label: String(r.label || r.fileName || "Download").trim().slice(0, 120),
      mimeType: String(r.mimeType || "").slice(0, 120),
      size: Math.max(0, Number(r.size) || 0),
      downloads: Math.max(0, Number(r.downloads) || 0),
    }));

module.exports = router;
module.exports.cleanResources = cleanResources;
