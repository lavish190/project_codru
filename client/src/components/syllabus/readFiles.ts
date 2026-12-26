// Turns what people already have (Excel, CSV, a Google Sheets link, a typed list, photos of a
// contents page) into an outline: [{ title, children: [...] }]. The first level is the subjects.
import type { Outline } from "./api";

const clean = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();
const item = (title: string): Outline => ({ title, children: [] });

// ==========================================
// ROWS OF A TABLE
// Every filled cell is a topic inside the last filled cell to its left, so merged cells and
// "chapter only on the first row" both work.
// ==========================================
const LEVEL_WORDS = "chapter|unit|lesson|module|section|theme|topic|concept|title|heading|strand|अध्याय|पाठ|इकाई|विषयवस्तु";
const HEADER = {
  serial: /^(#|sn|(s|sr|sl)\.?\s*(no|number)?\.?|(serial\s*)?(no|number)\.?|serial|क्र.*)$/i,
  subject: /^(subject|विषय)s?(\s*(name|title))?$/i,
  level: new RegExp(`^(name of )?(the )?((sub|sub[\\s-]*)*(${LEVEL_WORDS})s?|level\\s*\\d+)([\\s/&-]+(name|title|covered|no|unit|chapter|lesson|topic)s?)*$`, "i"),
  skip: /^(done|doubts?|status|progress|notes?|remarks?|comments?|pages?|page\s*(no|number)s?\.?|hours?|hrs|periods?|days?|marks?|weightage|date|completed?|teacher|links?|reference|books?)$/i,
};
const SUBJECT_LINE = /^subject\s*[:–-]\s*(.+)$/i;
const BOOK_LINE = /^(text\s*)?book\b/i; // "Book 1: Honeydew" above its chapters is not a chapter

interface Columns { serial: number; subject: number; levels: number[]; firstRow: number }

const findColumns = (rows: string[][]): Columns => {
  const width = Math.max(...rows.map((r) => r.length));
  const at = rows.slice(0, 12).findIndex((row) => row.some((cell) => HEADER.level.test(cell)) && !row.some((cell) => /\d{2,}/.test(cell)));
  if (at >= 0) {
    const head = Array.from({ length: width }, (_, c) => rows[at][c] || "");
    const first = head.findIndex((cell) => HEADER.level.test(cell));
    const levels = head.map((_, c) => c).filter((c) => c >= first && !HEADER.skip.test(head[c]) && !HEADER.serial.test(head[c]) && !HEADER.subject.test(head[c]));
    return { serial: head.findIndex((cell) => HEADER.serial.test(cell)), subject: head.findIndex((cell) => HEADER.subject.test(cell)), levels, firstRow: at + 1 };
  }
  // No headings: a first column of numbers is the S.No
  const numbered = width > 1 && rows.some((r) => r[0]) && rows.every((r) => !r[0] || /^\d+[.)]?$/.test(r[0]));
  const from = numbered ? 1 : 0;
  return { serial: numbered ? 0 : -1, subject: -1, levels: Array.from({ length: width - from }, (_, i) => i + from), firstRow: 0 };
};

const readRows = (cells: unknown[][], fallbackSubject: string): Outline[] => {
  const rows = cells.map((row) => Array.from(row || [], (cell) => clean(cell).replace(/^'(?=[=+\-@])/, "")));
  if (!rows.some((row) => row.some(Boolean))) return [];
  const { serial, subject: subjectColumn, levels, firstRow } = findColumns(rows);

  const named = rows.slice(0, firstRow).flat().map((cell) => cell.match(SUBJECT_LINE)?.[1]).find(Boolean);
  const subjects = new Map<string, Outline>();
  const open = (title: string) => {
    if (!subjects.has(title)) subjects.set(title, item(title));
    return subjects.get(title)!;
  };
  let subject = named || fallbackSubject;
  if (subjectColumn < 0) open(subject);

  let path: (Outline | undefined)[] = [];
  let lastSerial = "";
  rows.slice(firstRow).forEach((row) => {
    const nextSubject = subjectColumn >= 0 ? row[subjectColumn] : "";
    if (nextSubject && nextSubject !== subject) {
      subject = nextSubject;
      path = [];
    }
    const values = levels.map((c) => row[c] || "");
    const number = serial >= 0 ? row[serial] || "" : "";
    if (nextSubject && values.every((v) => !v)) open(subject);
    values.forEach((title, level) => {
      if (!title) return;
      const deeper = values.slice(level + 1).some(Boolean);
      if (level === 0 && !deeper && BOOK_LINE.test(title)) return;
      // "Motion | Speed" then "Motion | Velocity": still the same Motion
      const same = path[level]?.title === title && deeper && !(level === 0 && number && lastSerial && number !== lastSerial);
      if (same) return;
      const node = item(title);
      const parent = path.slice(0, level).filter(Boolean).pop() || open(subject);
      parent.children.push(node);
      path = [...path.slice(0, level), ...Array(Math.max(0, level - path.length)).fill(undefined), node];
    });
    if (number) lastSerial = number;
  });
  return [...subjects.values()];
};

// ==========================================
// EXCEL, CSV, GOOGLE SHEETS
// ==========================================
const bareName = (fileName: string) => clean(fileName.replace(/\.(xlsx|xlsm|xls|ods|csv|tsv|txt)$/i, "").replace(/_/g, " "));

const decode = (data: ArrayBuffer) => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data); // CSV saved by an older Excel
  }
};

export const readSpreadsheet = async (file: Blob, fileName: string): Promise<{ name: string; topics: Outline[] }> => {
  const XLSX = await import("xlsx");
  const data = await file.arrayBuffer();
  const plainText = /\.(csv|tsv|txt)$/i.test(fileName);
  let book;
  try {
    // raw: keeps "1/2" and "1.10" as they are written instead of turning them into dates or numbers
    book = plainText ? XLSX.read(decode(data), { type: "string", raw: true }) : XLSX.read(new Uint8Array(data), { type: "array" });
  } catch {
    throw new Error("We couldn't open this file. Please use Excel (.xlsx, .xls) or CSV.");
  }
  const name = bareName(fileName);
  const visible = book.SheetNames.filter((_, i) => !book.Workbook?.Sheets?.[i]?.Hidden);
  const topics = visible.flatMap((sheet) => {
    const unnamed = plainText || (visible.length === 1 && /^sheet\s*\d*$/i.test(sheet));
    const rows = XLSX.utils.sheet_to_json(book.Sheets[sheet], { header: 1, raw: false, defval: "" }) as unknown[][];
    return readRows(rows, unnamed ? name.split(" - ").pop() || "Subject" : sheet);
  });
  if (!topics.length) throw new Error("This file has no topics in it.");
  return { name, topics };
};

export const readSheetLink = async (link: string) => {
  const published = link.match(/docs\.google\.com\/spreadsheets\/d\/e\/([\w-]+)/);
  const google = link.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/);
  const oneDrive = /(sharepoint\.com|onedrive\.live\.com|1drv\.ms)/i.test(link);
  if (!google && !published && !oneDrive) throw new Error("Please paste a Google Sheets or OneDrive link.");
  const url = published ? `https://docs.google.com/spreadsheets/d/e/${published[1]}/pub?output=xlsx`
    : google ? `https://docs.google.com/spreadsheets/export?id=${google[1]}&exportFormat=xlsx`
    : `${link}${link.includes("?") ? "&" : "?"}download=1`;
  let file: Blob;
  try {
    const res = await fetch(url);
    if (!res.ok || /text\/html/i.test(res.headers.get("content-type") || "")) throw new Error("not a file");
    file = await res.blob();
  } catch {
    throw new Error("We couldn't open this link. Set it to \"Anyone with the link can view\", or download the file and add it here.");
  }
  const { topics } = await readSpreadsheet(file, "Sheet.xlsx");
  return { name: "", topics };
};

// ==========================================
// A TYPED OR PASTED LIST: one topic per line. Spaces in front, or numbers such as 1.2.1, put a
// topic inside the one above it. Cells copied from Excel work too.
// ==========================================
const NUMBER = /^\(?(\d+(?:\.\d+)*)[.):]*\s+(?=\S)/;
const NUMBERED = /^\(?\d+(?:(?:\.\d+)+[.):]*|[.):]+)\s+(?=\S)/; // "1." "2)" "1.1", but not "3 Idiots"

export const readList = (text: string): Outline[] => {
  const lines = text.replace(/\r/g, "").split("\n").filter((line) => line.trim());
  if (lines.some((line) => /\S\t+\S/.test(line))) {
    return readRows(lines.map((line) => line.split("\t")), "").flatMap((s) => (s.title ? [s] : s.children));
  }

  const rows = lines.map((line) => ({
    space: line.match(/^[\t \u00a0]*/)![0].replace(/\t/g, "    ").length,
    title: line.trim().replace(/^[-–*•▪◦●○]+\s+/, ""),
  }));
  const byNumber = rows.every((r) => r.space === rows[0].space) && rows.some((r) => /^\(?\d+\.\d+/.test(r.title));
  const outline: Outline[] = [];
  const path: { depth: number; node: Outline }[] = [];
  rows.forEach(({ space, title }) => {
    const depth = byNumber ? title.match(NUMBER)?.[1].split(".").length ?? (path[path.length - 1]?.depth || 0) + 1 : space;
    const node = item(clean(title.replace(byNumber ? NUMBER : NUMBERED, "")));
    if (!node.title) return;
    while (path.length && path[path.length - 1].depth >= depth) path.pop();
    (path.length ? path[path.length - 1].node.children : outline).push(node);
    path.push({ depth, node });
  });
  return outline;
};

// ==========================================
// PHOTOS OF A CONTENTS PAGE (read on the server)
// ==========================================
const SCAN_LIMIT = 10 * 1024 * 1024; // the server takes 15 MB in one go, and base64 adds a third
const toBase64 = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
  reader.onerror = () => reject(new Error("We couldn't open one of these photos."));
  reader.readAsDataURL(file);
});

export const preparePhotos = async (files: File[]) => {
  const { default: shrink } = await import("browser-image-compression");
  const ready = await Promise.all(files.map(async (file) => {
    if (!file.type.startsWith("image/")) return file;
    // A photo this browser can't open (HEIC on a laptop) goes as it is
    return shrink(file, { maxSizeMB: 1, maxWidthOrHeight: 2000, useWebWorker: false, fileType: "image/jpeg" }).catch(() => file);
  }));
  if (ready.reduce((sum, f) => sum + f.size, 0) > SCAN_LIMIT) throw new Error("These files are too big. Please add fewer at a time.");
  return Promise.all(ready.map(async (file, i) => ({ mimeType: file.type || files[i].type || "image/heic", data: await toBase64(file) })));
};
