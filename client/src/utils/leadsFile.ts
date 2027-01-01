// The CRM leads as an Excel or CSV file, one row per lead
import type { Lead, Task } from "../components/CRM";
import { save } from "../components/syllabus/saveFiles";
import { parseNotes } from "./leadNotes";
import { showPhone } from "./phone";

type Value = string | number | Date | null;
interface Column { title: string; width: number; of: (lead: Lead, next?: Task) => Value }

const date = (iso?: string | null) => (iso ? new Date(iso) : null);
const two = (n: number) => String(n).padStart(2, "0");
/** 2027-01-31, in this device's time zone */
export const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const stageOf = (lead: Lead) => lead.status || "New";

/** The unfinished task that is due first for each lead; tasks without a date come last */
export const nextTasks = (tasks: Task[]) => {
  const next = new Map<string, Task>();
  const due = (t: Task) => (t.dueDate ? new Date(t.dueDate).getTime() : Infinity);
  for (const task of tasks) {
    if (!task.leadId || task.status === "Completed") continue;
    const now = next.get(task.leadId._id);
    if (!now || due(task) < due(now)) next.set(task.leadId._id, task);
  }
  return next;
};

const COLUMNS: Column[] = [
  { title: "Name", width: 24, of: (l) => l.name || "" },
  { title: "Phone", width: 18, of: (l) => showPhone(l.phoneNumber) },
  { title: "Email", width: 28, of: (l) => l.email || "" },
  { title: "Stage", width: 16, of: stageOf },
  { title: "Source", width: 18, of: (l) => (l.sources || []).join(", ") },
  { title: "Added on", width: 18, of: (l) => date(l.createdAt) },
  { title: "Assigned to", width: 22, of: (l) => (l.assignedTo || []).map((u) => u.name || u.username).join(", ") },
  { title: "Next task", width: 28, of: (_, next) => next?.title || "" },
  { title: "Task due", width: 18, of: (_, next) => date(next?.dueDate) },
  { title: "Details sent on", width: 18, of: (l) => date(l.details?.sentAt) },
  { title: "Details status", width: 15, of: (l) => (l.details?.sentAt ? l.details.status || "sent" : "") },
  { title: "Meeting on", width: 18, of: (l) => date(l.meeting?.date) },
  { title: "Brochures asked for", width: 26, of: (l) => (l.plansRequested || []).join(", ") },
  { title: "Brochure views", width: 15, of: (l) => l.brochureViewCount || 0 },
  { title: "WhatsApp follow-up", width: 26, of: (l) => l.followUpStatus || "" },
];

// Each question of an ad form gets its own column; the rest of the notes stays together in "Notes"
const tableOf = (leads: Lead[], tasks: Task[]) => {
  const next = nextTasks(tasks);
  const questions = new Map<string, string>(); // the same question can differ in capitals or spaces between forms
  const notes = leads.map((lead) => {
    const answers = new Map<string, string[]>();
    const rest: string[] = [];
    for (const { question, text } of parseNotes(lead.description || "")) {
      if (!question) { rest.push(text); continue; }
      const title = question.trim().replace(/\s*:$/, "");
      const key = title.toLowerCase().replace(/\s+/g, " ");
      if (!questions.has(key)) questions.set(key, title);
      const given = answers.get(key) || [];
      if (!given.includes(text)) answers.set(key, [...given, text]); // someone can fill the form twice
    }
    return { answers, rest: rest.join("\n\n") };
  });
  return {
    head: [
      ...COLUMNS.map(({ title, width }) => ({ title, width })),
      ...[...questions.values()].map((title) => ({ title, width: 30 })),
      { title: "Notes", width: 60 },
    ],
    rows: leads.map((lead, i): Value[] => [
      ...COLUMNS.map((c) => c.of(lead, next.get(lead._id))),
      ...[...questions.keys()].map((key) => (notes[i].answers.get(key) || []).join("; ")),
      notes[i].rest,
    ]),
  };
};

export const saveLeadsExcel = async (name: string, leads: Lead[], tasks: Task[]) => {
  const table = tableOf(leads, tasks);
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  book.creator = "CuTe Learning";
  const sheet = book.addWorksheet("Leads", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
  sheet.columns = table.head.map(({ title, width }) => ({ header: title, width }));
  const head = sheet.getRow(1);
  head.height = 36; // a form question can take two lines
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1765A4" } }; });

  for (const row of table.rows) {
    // Excel has no time zones and would show the UTC time, so the local one is passed as if it were UTC
    const added = sheet.addRow(row.map((v) => (v instanceof Date ? new Date(v.getTime() - v.getTimezoneOffset() * 60000) : v)));
    row.forEach((v, i) => { if (v instanceof Date) added.getCell(i + 1).numFmt = "dd mmm yyyy, h:mm AM/PM"; });
    added.alignment = { vertical: "top", wrapText: true };
  }
  head.alignment = { vertical: "middle", wrapText: true };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: leads.length + 1, column: table.head.length } };
  save(await book.xlsx.writeBuffer(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `${name}.xlsx`);
};

export const saveLeadsCsv = (name: string, leads: Lead[], tasks: Task[]) => {
  const cell = (value: Value) => {
    let text = value instanceof Date ? `${dayOf(value)} ${two(value.getHours())}:${two(value.getMinutes())}` : String(value ?? "");
    // Leads type their own name and notes: a cell starting with = + - @ would run as a formula in Excel
    if (!/^\+\d+$/.test(text)) text = text.replace(/^(?=[=+\-@\t\r])/, "'");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const table = tableOf(leads, tasks);
  const rows = [table.head.map((c) => c.title), ...table.rows];
  // The mark at the start makes Excel read Hindi correctly
  save(`\ufeff${rows.map((row) => row.map(cell).join(",")).join("\r\n")}`, "text/csv;charset=utf-8", `${name}.csv`);
};
