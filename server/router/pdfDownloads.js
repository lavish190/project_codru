// Public PDFs for the website (curiousteamlearning.com), made from the website repo with tools/pdf.
//   GET /syllabus-pdf/nios/class-3    -> assets/pdfs/syllabus/nios/class-3.pdf (lkg, ukg, then classes or grades 1 to 12)
//   GET /guide-pdf/nios-homeschooling-guide -> assets/pdfs/guides/nios-homeschooling-guide.pdf
// Each one downloads with a readable file name; add ?view=1 to open it in the browser instead.
const express = require("express");
const path = require("path");
const { PDF_NAME, getDetailsPdf } = require("../utils/leadDetails");

const router = express.Router();
const PDFS = path.join(__dirname, "..", "assets", "pdfs");
const BOARDS = {
  nios: { unit: "class", name: "NIOS" },
  igcse: { unit: "grade", name: "IGCSE-Route" },
};
// Slug -> download file name. Keep in step with src/content/guides.json in the website repo.
const GUIDES = {
  "nios-homeschooling-guide": "CuTe-NIOS-Homeschooling-Guide-2026-27.pdf",
  "igcse-homeschooling-guide": "CuTe-IGCSE-Homeschooling-Guide-2026-27.pdf",
  "starting-homeschooling-first-month": "CuTe-Starting-Homeschooling-First-Month-Guide.pdf",
};

function setPdfHeaders(req, res, fileName) {
  const disposition = req.query.view === "1" ? "inline" : "attachment";
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `${disposition}; filename="${fileName}"`);
}

function sendPdf(req, res, file, fileName, notFound) {
  setPdfHeaders(req, res, fileName);
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.sendFile(file, (err) => {
    if (err && !res.headersSent) res.status(404).send(notFound);
  });
}

router.get("/syllabus-pdf/:board/:slug", (req, res) => {
  const board = BOARDS[req.params.board];
  const match = board && new RegExp(`^(?:(lkg|ukg)|${board.unit}-(1[0-2]|[1-9]))$`).exec(req.params.slug);
  if (!match) return res.status(404).send("Syllabus not found.");

  const unit = board.unit[0].toUpperCase() + board.unit.slice(1);
  const year = match[1] ? match[1].toUpperCase() : `${unit}-${match[2]}`;
  sendPdf(req, res, path.join(PDFS, "syllabus", req.params.board, `${req.params.slug}.pdf`),
    `CuTe-${board.name}-${year}-Syllabus.pdf`, "Syllabus not found.");
});

// Sent to leads, and the team can replace it from the Management page, so it is never cached
router.get("/guide-pdf/details-and-fees", async (req, res) => {
  try {
    const pdf = await getDetailsPdf();
    setPdfHeaders(req, res, PDF_NAME);
    res.setHeader("Cache-Control", "no-cache");
    res.send(pdf);
  } catch (err) {
    console.error("Details PDF error:", err.message);
    res.status(500).send("Couldn't open the PDF. Please try again.");
  }
});

router.get("/guide-pdf/:slug", (req, res) => {
  const fileName = Object.prototype.hasOwnProperty.call(GUIDES, req.params.slug) && GUIDES[req.params.slug];
  if (!fileName) return res.status(404).send("Guide not found.");
  sendPdf(req, res, path.join(PDFS, "guides", `${req.params.slug}.pdf`), fileName, "Guide not found.");
});

module.exports = router;
