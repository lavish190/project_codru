// Downloads: Excel (one tab per subject), CSV and PDF. Excel and CSV can be changed and
// imported again (readFiles.ts reads them back), so they hold the topics without ticks.
import type { TopicNode } from "./tree";
import { branchStats, inside, percentOf, plural } from "./tree";

const LEVEL_NAMES = ["Chapter Name", "Topic Name", "Sub-Topic Name", "Sub-Sub-Topic Name", "Level 5", "Level 6", "Level 7"];
const LEVEL_WIDTHS = [45, 40, 35, 35, 30, 30, 30];

export const save = (content: BlobPart, type: string, fileName: string) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = fileName.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
};

// Columns needed below the subject: always at least Chapter, Topic, Sub-Topic and Sub-Sub-Topic
const levelsIn = (nodes: TopicNode[]) => Math.max(4, ...nodes.flatMap(inside).map((n) => n.level - 1));

// ==========================================
// EXCEL
// ==========================================
export const saveExcel = async (name: string, subjects: TopicNode[]) => {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  book.creator = "CuTe Learning";
  const levels = levelsIn(subjects);
  const usedNames = new Set(["history"]); // Excel keeps this one for itself

  // Tab names are short and must differ; the full subject name is on the first row
  const tabName = (title: string) => {
    const base = title.replace(/[\\/*?:[\]]/g, " ").replace(/\s+/g, " ").replace(/^'+|'+$/g, "").trim() || "Subject";
    for (let i = 1; ; i += 1) {
      const end = i === 1 ? "" : ` ${i}`;
      const tab = base.slice(0, 31 - end.length).trim() + end;
      if (!usedNames.has(tab.toLowerCase())) {
        usedNames.add(tab.toLowerCase());
        return tab;
      }
    }
  };

  const line = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
  const border = { top: line, left: line, bottom: line, right: line };
  const fill = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });

  subjects.forEach((subject) => {
    const sheet = book.addWorksheet(tabName(subject.title), { views: [{ state: "frozen", ySplit: 2 }] });
    sheet.columns = [8, ...LEVEL_WIDTHS.slice(0, levels)].map((width) => ({ width }));

    sheet.mergeCells(1, 1, 1, levels + 1);
    const title = sheet.getCell(1, 1);
    title.value = `Subject: ${subject.title}`;
    title.font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
    title.fill = fill("FF1765A4");
    title.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    sheet.getRow(1).height = 30;

    const head = sheet.getRow(2);
    ["S.No", ...LEVEL_NAMES.slice(0, levels)].forEach((text, i) => { head.getCell(i + 1).value = text; });
    head.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
    head.height = 24;

    // A topic's cell covers the rows of everything inside it
    let row = 3;
    const draw = (node: TopicNode, column: number) => {
      const from = row;
      sheet.getCell(from, column).value = node.title;
      node.children.forEach((child) => draw(child, column + 1));
      if (!node.children.length) row += 1;
      if (row - 1 > from) sheet.mergeCells(from, column, row - 1, column);
    };
    subject.children.forEach((chapter, i) => {
      const from = row;
      sheet.getCell(from, 1).value = i + 1;
      draw(chapter, 2);
      if (row - 1 > from) sheet.mergeCells(from, 1, row - 1, 1);
      const cell = sheet.getCell(from, 2);
      cell.font = { bold: true, color: { argb: "FF1765A4" } };
      cell.fill = fill("FFF8FAFC");
    });

    for (let r = 2; r < row; r += 1) {
      for (let c = 1; c <= levels + 1; c += 1) {
        const cell = sheet.getCell(r, c);
        cell.border = border;
        cell.alignment = { vertical: "middle", horizontal: c === 1 || r === 2 ? "center" : "left", wrapText: true };
        if (r === 2) cell.fill = fill("FF0F172A");
      }
    }
  });

  if (!subjects.length) book.addWorksheet("Subject");
  save(await book.xlsx.writeBuffer(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `${name}.xlsx`);
};

// An example people can fill in and import
export const saveSample = () => {
  let id = 0;
  const node = (level: number, title: string, children: TopicNode[] = []): TopicNode => {
    id += 1;
    return { _id: String(id), parentId: null, title, level, children };
  };
  return saveExcel("Syllabus sample", [
    node(1, "Physics", [
      node(2, "Motion", [node(3, "Speed and velocity"), node(3, "Acceleration", [node(4, "Uniform acceleration"), node(4, "Graphs of motion")])]),
      node(2, "Laws of motion", [node(3, "Friction")]),
    ]),
    node(1, "Chemistry", [node(2, "Atoms and molecules"), node(2, "Structure of the atom")]),
  ]);
};

// ==========================================
// CSV: one row per last topic, with everything above it repeated
// ==========================================
export const saveCsv = (name: string, subjects: TopicNode[]) => {
  const levels = levelsIn(subjects);
  // A cell that starts with = + - @ would run as a formula when the file is opened in Excel
  const cell = (value: string | number) => {
    const text = String(value).replace(/^(?=[=+\-@])/, "'");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const rows: (string | number)[][] = [["Subject", "S.No", ...LEVEL_NAMES.slice(0, levels)]];
  const add = (node: TopicNode, start: (string | number)[]) => {
    const path = [...start, node.title];
    if (node.children.length) node.children.forEach((child) => add(child, path));
    else rows.push(path);
  };
  subjects.forEach((subject) => {
    if (!subject.children.length) rows.push([subject.title]);
    subject.children.forEach((chapter, i) => add(chapter, [subject.title, i + 1]));
  });
  const text = rows.map((r) => Array.from({ length: levels + 2 }, (_, i) => cell(r[i] ?? "")).join(",")).join("\r\n");
  save(`\ufeff${text}`, "text/csv;charset=utf-8", `${name}.csv`); // the mark makes Excel read Hindi correctly
};

// ==========================================
// PDF
// jsPDF's own fonts only know English letters. Any other text (Hindi, ₹, √) is drawn on a small
// canvas with the device's fonts and placed as a picture.
// ==========================================
const PAGE = { width: 210, height: 297, side: 14, bottom: 16 };
const BLUE: [number, number, number] = [23, 101, 164];
const GREEN: [number, number, number] = [34, 197, 94];
const RED: [number, number, number] = [220, 38, 38];
const DARK: [number, number, number] = [31, 41, 55];
const GREY: [number, number, number] = [107, 114, 128];
const LIGHT: [number, number, number] = [226, 232, 240];

interface PdfOptions { name: string; subjects: TopicNode[]; person?: string; progress: boolean }

export const savePdf = async ({ name, subjects, person, progress }: PdfOptions) => {
  const { default: JsPdf } = await import("jspdf");
  const doc = new JsPdf();
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d")!;
  const MM = 25.4 / 72; // one point in millimetres
  const SHARP = 4; // canvas pixels per point

  const isPlain = (text: string) => /^[\x20-\x7e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]*$/.test(text);
  const canvasFont = (size: number, bold: boolean) => `${bold ? "bold " : ""}${size * SHARP}px "Noto Sans Devanagari", "Nirmala UI", "Kohinoor Devanagari", Arimo, Arial, sans-serif`;

  const widthOf = (text: string, size: number, bold: boolean) => {
    if (isPlain(text)) {
      doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
      return doc.getTextWidth(text);
    }
    pen.font = canvasFont(size, bold);
    return (pen.measureText(text).width / SHARP) * MM;
  };

  const wrap = (text: string, size: number, bold: boolean, max: number) => {
    const lines: string[] = [];
    let line = "";
    text.split(" ").forEach((word) => {
      const next = line ? `${line} ${word}` : word;
      if (line && widthOf(next, size, bold) > max) {
        lines.push(line);
        line = word;
      } else line = next;
    });
    return [...lines, line];
  };

  const write = (text: string, x: number, y: number, { size = 9, bold = false, color = DARK, align = "left" as "left" | "right" } = {}) => {
    const left = align === "right" ? x - widthOf(text, size, bold) : x;
    if (isPlain(text)) {
      doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size).setTextColor(...color).text(text, left, y);
      return;
    }
    const wide = widthOf(text, size, bold);
    const up = size * 1.15;
    const tall = size * 1.6;
    canvas.width = Math.ceil((wide / MM) * SHARP) + 2;
    canvas.height = Math.ceil(tall * SHARP);
    pen.font = canvasFont(size, bold);
    pen.fillStyle = `rgb(${color.join(",")})`;
    pen.fillText(text, 0, up * SHARP);
    doc.addImage(canvas.toDataURL("image/png"), "PNG", left, y - up * MM, (canvas.width / SHARP) * MM, tall * MM, undefined, "FAST");
  };

  let y = 0;
  const room = (height: number) => {
    if (y + height <= PAGE.height - PAGE.bottom) return;
    doc.addPage();
    y = PAGE.side + 4;
  };
  const bar = (x: number, top: number, width: number, percent: number, height = 1.8) => {
    doc.setFillColor(...LIGHT).roundedRect(x, top, width, height, height / 2, height / 2, "F");
    if (percent > 0) doc.setFillColor(...(percent === 100 ? GREEN : BLUE)).roundedRect(x, top, Math.max(height, (width * percent) / 100), height, height / 2, height / 2, "F");
  };

  // Heading
  const all = subjects.flatMap((s) => [s, ...inside(s)]);
  const done = all.filter((n) => n.done).length;
  const doubts = all.filter((n) => n.doubt).length;
  const percent = percentOf(done, all.length);
  const right = PAGE.width - PAGE.side;
  const titleLines = wrap(name, 18, true, right - PAGE.side - (progress ? 34 : 0)).slice(0, 3);
  const band = 22 + titleLines.length * 8;
  doc.setFillColor(...BLUE).rect(0, 0, PAGE.width, band, "F");
  titleLines.forEach((line, i) => write(line, PAGE.side, 16 + i * 8, { size: 18, bold: true, color: [255, 255, 255] }));
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  write([person, progress ? `Progress on ${today}` : plural(all.length, "topic")].filter(Boolean).join("  ·  "), PAGE.side, band - 6, { size: 10, color: [219, 234, 254] });
  if (progress) write(`${percent}%`, right, 19, { size: 26, bold: true, color: [255, 255, 255], align: "right" });
  y = band + 10;

  if (progress) {
    write(`${done} of ${plural(all.length, "topic")} done${doubts ? `, ${plural(doubts, "open doubt")}` : ""}`, PAGE.side, y, { size: 11, bold: true });
    y += 8;
    subjects.forEach((subject) => {
      room(9);
      const stats = branchStats(subject);
      write(wrap(subject.title, 9.5, false, 88)[0], PAGE.side, y, { size: 9.5 });
      bar(110, y - 2.2, 62, stats.percent);
      write(`${stats.percent}%  (${stats.done}/${stats.total})`, right, y, { size: 8.5, color: GREY, align: "right" });
      y += 6.5;
    });
    y += 5;
  }

  // Every topic, with a box to tick
  const mark = (node: TopicNode, x: number) => {
    doc.setLineWidth(0.3);
    if (progress && node.done) {
      doc.setFillColor(...GREEN).setDrawColor(...GREEN).roundedRect(x, y - 2.9, 3.4, 3.4, 0.7, 0.7, "FD");
      doc.setDrawColor(255, 255, 255).setLineWidth(0.5).line(x + 0.8, y - 1.2, x + 1.5, y - 0.5).line(x + 1.5, y - 0.5, x + 2.7, y - 2.1);
    } else doc.setDrawColor(156, 163, 175).roundedRect(x, y - 2.9, 3.4, 3.4, 0.7, 0.7, "S");
  };
  const topic = (node: TopicNode, depth: number) => {
    const x = PAGE.side + 2 + Math.min(depth, 6) * 6;
    const parent = node.children.length > 0;
    const doubt = progress && node.doubt;
    const lines = wrap(node.title, 9, parent, right - x - 6 - (doubt ? 16 : 0));
    room(lines.length * 4.4 + 1.2);
    mark(node, x);
    lines.forEach((line, i) => write(line, x + 5.5, y + i * 4.4, { size: 9, bold: parent }));
    if (doubt) write("Doubt", right, y, { size: 8, bold: true, color: RED, align: "right" });
    y += lines.length * 4.4 + 1.2;
    node.children.forEach((child) => topic(child, depth + 1));
  };
  subjects.forEach((subject) => {
    const lines = wrap(subject.title, 12, true, right - PAGE.side - 12);
    room(lines.length * 5.5 + 14); // never leave a heading alone at the end of a page
    mark(subject, PAGE.side + 2);
    lines.forEach((line, i) => write(line, PAGE.side + 7.5, y + i * 5.5, { size: 12, bold: true, color: BLUE }));
    y += lines.length * 5.5;
    doc.setDrawColor(...LIGHT).setLineWidth(0.3).line(PAGE.side, y - 2, right, y - 2);
    y += 3;
    subject.children.forEach((child) => topic(child, 1));
    y += 5;
  });

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    write("CuTe Learning  ·  curiousteamlearning.com", PAGE.side, PAGE.height - 8, { size: 8, color: GREY });
    write(`${page} / ${pages}`, right, PAGE.height - 8, { size: 8, color: GREY, align: "right" });
  }
  doc.save(`${[person, name].filter(Boolean).join(" ")}${progress ? " progress" : ""}.pdf`.replace(/[\\/:*?"<>|]+/g, " "));
};
