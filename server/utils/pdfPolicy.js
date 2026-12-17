// Locks down what pdfmake may read while building PDFs (I6).
// Images in our templates are already turned into data: URLs, so only our font
// files and a few known image hosts are ever needed.
const path = require("path");

const FONTS_DIR = path.resolve(__dirname, "..", "fonts") + path.sep;
const STANDARD_FONTS = new Set([
  "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique",
  "Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic",
  "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique", "Symbol", "ZapfDingbats"
]);
const ALLOWED_URL_PREFIXES = [
  "https://res.cloudinary.com/da6jhcsmm/",
  "https://bwipjs-api.metafloor.com/"
];

const applyPdfPolicy = (pdfmake) => {
  pdfmake.setLocalAccessPolicy((p) => {
    if (typeof p !== "string") return false;
    if (STANDARD_FONTS.has(p)) return true;
    return path.resolve(p).startsWith(FONTS_DIR);
  });
  pdfmake.setUrlAccessPolicy((url) => typeof url === "string" && ALLOWED_URL_PREFIXES.some((pre) => url.startsWith(pre)));
};

module.exports = { applyPdfPolicy };
