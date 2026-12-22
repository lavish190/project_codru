// Public syllabus PDFs for the website's syllabus pages (curiousteamlearning.com/syllabus/...).
// Files: assets/pdfs/syllabus/nios/class-1..12.pdf and assets/pdfs/syllabus/igcse/grade-1..12.pdf,
// made from the website repo with tools/syllabus_pdf. GET /syllabus-pdf/nios/class-3 downloads one;
// add ?view=1 to open it in the browser instead.
const express = require("express");
const path = require("path");

const router = express.Router();
const DIR = path.join(__dirname, "..", "assets", "pdfs", "syllabus");
const BOARDS = {
  nios: { unit: "class", name: "NIOS" },
  igcse: { unit: "grade", name: "IGCSE-Route" },
};

router.get("/syllabus-pdf/:board/:slug", (req, res) => {
  const board = BOARDS[req.params.board];
  const match = board && new RegExp(`^${board.unit}-(1[0-2]|[1-9])$`).exec(req.params.slug);
  if (!match) return res.status(404).send("Syllabus not found.");

  const grade = match[1];
  const unit = board.unit[0].toUpperCase() + board.unit.slice(1);
  const fileName = `CuTe-${board.name}-${unit}-${grade}-Syllabus.pdf`;
  const disposition = req.query.view === "1" ? "inline" : "attachment";

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `${disposition}; filename="${fileName}"`);
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.sendFile(path.join(DIR, req.params.board, `${req.params.slug}.pdf`), (err) => {
    if (err && !res.headersSent) res.status(404).send("Syllabus not found.");
  });
});

module.exports = router;
