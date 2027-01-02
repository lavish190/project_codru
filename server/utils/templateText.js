// The {{1}}, {{2}}... blanks in a WhatsApp template's text

// The highest {{n}}: how many values Meta expects
const blanksIn = (body) => Math.max(0, ...[...String(body || "").matchAll(/\{\{(\d+)\}\}/g)].map((m) => +m[1]));
const fill = (body, variables) => body.replace(/\{\{(\d+)\}\}/g, (all, n) => variables[n - 1] ?? all);

module.exports = { blanksIn, fill };
