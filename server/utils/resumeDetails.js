// Reads the applicant's name, email and phone from a resume PDF with plain rules (no AI,
// nothing leaves the server). Email and phone follow fixed patterns, so they are found in
// almost any layout. The name is a best guess from several clues: a "Name:" label, the
// biggest text on page 1, the top lines, the email and the PDF's own title. When no line is
// a confident match it stays empty and the applicant types it in the form, which is better
// than showing someone else's name. Resumes saved as pictures have no text at all, so all
// three stay empty for those and the applicant fills them in.
// PDF text comes from Mozilla's PDF.js (pdfjs-dist), the same reader Firefox uses. It opens
// far more PDFs than the old pdf-parse 1 (built on PDF.js from 2018). It only ships as an
// ES module, so it's loaded once with import().
let pdfjsPromise;
const loadPdfjs = () => (pdfjsPromise ||= import("pdfjs-dist/legacy/build/pdf.mjs"));
const MAX_PAGES = 10; // a resume is a few pages; don't spend time on a 200-page upload

const MAX_TEXT = 20000;
const EMAIL_RE = /[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const PHONE_LABEL_RE = /(phone|mobile|mob|cell|contact|tel|whats\s*app|ph|call)\b/i;
const PHONE_RE = /(?:\+|\(\+?)?\d[\d\s().\-–]{7,22}\d/g;

// Words that are headings, job titles, skills, greetings or small words: never a name.
const NOT_NAME_WORDS = new Set(`
resume curriculum vitae cv bio biodata profile summary objective career about contact contacts details
personal information info education academic academics qualification qualifications skills skill
experience experiences work employment history projects project internship internships training
certifications certification certificate courses achievements awards honors honours languages
language hobbies interests references reference declaration activities extracurricular volunteer
volunteering portfolio publications strengths expertise tools software technical soft key core
hello hi hey welcome i im am my me myself name full page thank thanks you
in at on of the a an and or for with to from by as is are be my our your
student intern fresher graduate undergraduate postgraduate candidate applicant aspiring
designer developer engineer manager analyst teacher tutor educator consultant executive marketing
assistant specialist coordinator officer associate artist writer editor scientist architect
freelancer photographer accountant administrator director founder ceo cto lead head senior junior
trainee researcher programmer coder animator illustrator creator strategist planner counsellor
counselor psychologist therapist nurse doctor lawyer advocate chef sales support operations
graphic graphics ui ux web frontend front backend back full stack software data digital content
social media product business finance financial hr human resources visual motion fashion interior
mechanical civil electrical computer science tech btech mtech bsc msc ba ma bcom mcom mba bba
creative passionate motivated dedicated enthusiastic professional experienced highly results driven
adobe photoshop illustrator indesign premiere figma canva microsoft office excel word powerpoint
python java javascript typescript react node html css sql mongodb autocad tally google
communication leadership teamwork management problem solving time
phone mobile email mail address linkedin github behance dribbble website www http https india
`.trim().split(/\s+/));

const clean = (text) => String(text || "")
  .normalize("NFKC") // ligatures (ﬁ), full-width ＠ and digits become normal characters
  .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "") // zero-width and soft-hyphen characters
  .replace(/\u00A0/g, " ")
  .replace(/\r/g, "");

const lettersOnly = (s) => String(s || "").toLowerCase().replace(/[^a-z]/g, "");

// "ANANYA" or "ananya" -> "Ananya"; mixed case such as "McDonald" stays as written.
const tidyWord = (w) => {
  if (w === w.toUpperCase() || w === w.toLowerCase()) {
    return w.toLowerCase().replace(/(^|[-'’.])(\p{L})/gu, (m, p, c) => p + c.toUpperCase());
  }
  return w;
};

const findEmail = (text) => {
  // Joins "name @ gmail . com" spacing, then trims words glued on after the domain
  // (PDF text often runs "…@gmail.comLinkedIn" together).
  const joined = text
    .replace(/[ \t]*@[ \t]*/g, "@")
    .replace(/@([A-Za-z0-9-]+)[ \t]*\.[ \t]*([A-Za-z]{2,})/g, "@$1.$2");
  for (const m of joined.matchAll(EMAIL_RE)) {
    let email = m[0].replace(/\.+$/, "");
    const tld = email.match(/\.([A-Za-z]+)$/);
    if (tld) {
      const glued = tld[1].match(/^([a-z]{2,})[A-Z]/); // "comLinkedIn" -> "com"
      const known = tld[1].length > 6 && tld[1].match(/^(com|in|org|net|edu|co|io)/i);
      if (glued) email = email.slice(0, email.length - tld[1].length) + glued[1];
      else if (known) email = email.slice(0, email.length - tld[1].length) + known[1];
    }
    // References at the end carry other people's emails: the applicant's comes first.
    return email.toLowerCase();
  }
  return "";
};

// Indian mobiles become 10 digits (the form's format); other countries keep "+<digits>".
const normalisePhone = (raw) => {
  const hasPlus = /^\s*\(?\+/.test(raw);
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0") && /^[6-9]/.test(digits.slice(1))) return digits.slice(1);
  if (digits.length === 10 && /^[6-9]/.test(digits) && !hasPlus) return digits;
  if (hasPlus && digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  return "";
};

const findPhone = (text) => {
  const candidates = [];
  for (const m of text.matchAll(PHONE_RE)) {
    const phone = normalisePhone(m[0].trim());
    if (!phone) continue;
    const before = text.slice(Math.max(0, m.index - 25), m.index);
    candidates.push({ phone, labelled: PHONE_LABEL_RE.test(before) });
  }
  if (!candidates.length) return "";
  return (candidates.find((c) => c.labelled) || candidates[0]).phone;
};

const emailNameParts = (email) => (email.split("@")[0] || "")
  .toLowerCase().replace(/\d+/g, " ").split(/[._\-+\s]+/).filter((p) => p.length >= 2);

// A line that could be a name: 1 to 4 words of letters (initials and hyphens allowed).
const nameWords = (line) => {
  const words = String(line || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length < 1 || words.length > 4) return null;
  if (!words.every((w) => /^\p{L}[\p{L}'’\-]*\.?$/u.test(w))) return null;
  if (words.some((w) => !/^\p{L}\.$/u.test(w) && NOT_NAME_WORDS.has(lettersOnly(w)))) return null; // "A." is an initial
  const letters = words.join("").replace(/[^\p{L}]/gu, "");
  if (letters.length < 3 || letters.length > 40) return null;
  return words;
};

// "J O H N   D O E" (letters spaced out by the design) -> "JOHN DOE".
const unspace = (line) => {
  const t = line.trim();
  if (!/^(\p{L} ){2,}\p{L}(\s{2,}(\p{L} )*\p{L})*$/u.test(t)) return line;
  return t.split(/\s{2,}/).map((part) => part.replace(/ /g, "")).join(" ");
};

// "PRIYASHARMA" glued together, split back using the email ("priya.sharma@…").
const splitByEmail = (word, emailParts) => {
  if (emailParts.length < 2 || lettersOnly(word) !== emailParts.join("")) return null;
  const out = [];
  let at = 0;
  for (const p of emailParts) { out.push(word.slice(at, at + p.length)); at += p.length; }
  return out;
};

const findName = (text, email, meta = {}, bigLines = []) => {
  const lines = text.split("\n").map((l) => unspace(l).replace(/[|•·▪●]/g, " ").trim()).filter(Boolean);
  const emailParts = email ? emailNameParts(email) : [];
  const emailLetters = email ? lettersOnly(email.split("@")[0]) : "";
  const metaText = lettersOnly(`${meta.Title || ""} ${meta.Author || ""}`);
  const bigRank = new Map(bigLines.slice(0, 3).map((l, i) => [lettersOnly(unspace(l)), i]));

  // 1. A labelled name near the top: "Name: Priya Sharma".
  for (const line of lines.slice(0, 40)) {
    const m = line.match(/^(?:full\s+)?name\s*[:\-–]\s*(.+)$/i);
    const words = m && nameWords(m[1]);
    if (words) return words.map(tidyWord).join(" ");
  }

  // 2. "Hello, I'm Aarav Mehta" / "My name is Aarav Mehta", near the start only.
  const intro = text.slice(0, 600).match(/(?:\b[Ii]['’]?\s?[Aa]?[Mm]|\b[Mm]y name is)\s+((?:\p{Lu}[\p{L}'’\-]*\.?[ \t]?){2,4})/u);
  const introWords = intro && nameWords(intro[1].trim());
  if (introWords && introWords.length >= 2) return introWords.map(tidyWord).join(" ");

  // 3. Score the top lines. Designs put headings, a job title or a sidebar first, so look
  //    beyond line 1 and use the biggest text, the email and the PDF title as cross-checks.
  let best = null;
  const top = lines.slice(0, 30);
  // The biggest text counts wherever the PDF happens to store it (some draw the name last).
  const bigKeys = new Set(bigRank.keys());
  const extra = lines.slice(30).filter((l) => bigKeys.has(lettersOnly(l)));
  [...top, ...extra].forEach((line, i) => {
    const single = nameWords(line);
    const options = [{ words: single, keys: [lettersOnly(line)] }];
    if (single && single.length === 1) {
      const split = splitByEmail(single[0], emailParts);
      if (split) options.push({ words: split, keys: [lettersOnly(line)], proof: true });
      const nextWords = nameWords(top[i + 1]); // "PRIYA" / "SHARMA" on two lines
      if (nextWords && nextWords.length === 1) {
        options.push({ words: [...single, ...nextWords], keys: [lettersOnly(line), lettersOnly(top[i + 1])], joined: true });
      }
    }
    for (const { words, keys, joined, proof } of options) {
      if (!words) continue;
      const parts = words.map(lettersOnly).filter(Boolean);
      const matchesEmail = emailParts.some((e) => parts.some((p) => p.length >= 3 && (e.includes(p) || (e.length >= 3 && p.includes(e)))));
      const allInEmail = emailLetters && emailLetters.includes(parts.join(""));
      const inMeta = metaText && parts.every((p) => metaText.includes(p));
      const ranks = keys.map((k) => (bigRank.has(k) ? bigRank.get(k) : 9));
      const sizeRank = Math.max(...ranks);
      let score = 0;
      if (words.length >= 2) score += 2;
      else score -= 2; // one word alone is rarely the full name
      if (words.every((w) => /^\p{Lu}/u.test(w))) score += 1; // Title Case or CAPITALS
      if (matchesEmail) score += 3;
      if (allInEmail || proof) score += 1;
      if (inMeta) score += 2;
      if (sizeRank === 0) score += 3; else if (sizeRank === 1) score += 1.5; else if (sizeRank === 2) score += 0.5;
      if (joined && !(matchesEmail || inMeta || sizeRank <= 1)) score -= 3; // join two lines only with proof
      score -= Math.min(i, 10) * 0.15; // earlier is likelier
      if (!best || score > best.score) best = { score, words };
    }
  });
  if (best && best.score >= 3.5) return best.words.map(tidyWord).join(" "); // needs a second clue

  // 4. The email itself, when its parts appear as words in the resume ("priya.sharma@…").
  const textLetters = lettersOnly(text);
  if (emailParts.length >= 2 && emailParts.every((p) => /^[a-z]{2,}$/.test(p) && !NOT_NAME_WORDS.has(p) && textLetters.includes(p))) {
    const words = emailParts.slice(0, 3).map((p) => {
      const m = text.match(new RegExp(`\\b${p}\\b`, "i"));
      return tidyWord(m ? m[0] : p);
    });
    if (nameWords(words.join(" "))) return words.join(" ");
  }

  return ""; // not sure: the applicant types it
};

// Works on text alone (used by tests). bigLines = page-1 lines, biggest font first.
const extractResumeDetails = (rawText, meta = {}, bigLines = []) => {
  const text = clean(rawText).slice(0, MAX_TEXT);
  const email = findEmail(text);
  const phone = findPhone(text.replace(EMAIL_RE, " "));
  const name = findName(text, email, meta, bigLines.map(clean));
  return { name, email, phone };
};

// Joins the pieces of one printed line. A space goes where pieces sit apart, so
// "name@gmail.com" and "+91…" don't run together. Designs that place every letter on its
// own ("K A B I R") have even gaps between letters, so only a clearly wider gap is a space.
const joinLine = (items) => {
  const gaps = [];
  for (let i = 1; i < items.length; i++) gaps.push(items[i].x - items[i - 1].end);
  const singles = items.filter((it) => it.str.trim().length === 1).length;
  const letterByLetter = items.length >= 4 && singles / items.length >= 0.6;
  const sorted = gaps.filter((g) => g > 0).sort((a, b) => a - b);
  const typical = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  let text = items[0].str;
  for (let i = 1; i < items.length; i++) {
    const { str, size } = items[i];
    const gap = gaps[i - 1];
    const wide = letterByLetter ? gap > Math.max(typical * 1.8, typical + size * 0.2) : gap > size * 0.25;
    if (wide && !/\s$/.test(text) && !/^\s/.test(str)) text += " ";
    text += str;
  }
  return text;
};

// Lines are built the way pdf-parse built them (a new line whenever the height changes),
// plus page 1's font sizes, to spot the name as the biggest text.
const readPdfText = async (buffer) => {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false, // never run code from inside a PDF
    enableXfa: false,
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false, // read what it can from a damaged file
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const page1 = [];
    const pages = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const lines = [];
      let lastY;
      for (const item of content.items) {
        if (typeof item.str !== "string") continue; // marked-content markers carry no text
        const [, , , d, x, y] = item.transform;
        const piece = { str: item.str, x, end: x + (item.width || 0), size: Math.abs(d) || item.height || 0 };
        if (lastY === y && lines.length) lines[lines.length - 1].push(piece);
        else lines.push([piece]);
        lastY = y;
      }
      const texts = lines.map(joinLine);
      if (n === 1) {
        lines.forEach((items, i) => {
          if (texts[i].trim()) page1.push({ text: texts[i].trim(), size: Math.max(...items.map((it) => it.size)) });
        });
      }
      pages.push(texts.join("\n"));
      page.cleanup();
    }
    let info = {};
    try { info = (await doc.getMetadata()).info || {}; } catch { /* no metadata is fine */ }
    return { text: pages.join("\n\n"), info, page1 };
  } finally {
    await task.destroy();
  }
};

const readResume = async (buffer) => {
  let data;
  try {
    data = await readPdfText(buffer);
  } catch (err) {
    // A broken or password-locked PDF: let the upload go on with empty boxes for the
    // applicant to fill, instead of stopping the application with an error.
    console.warn("[Resume] Could not read the PDF text:", err && err.message);
    return { name: "", email: "", phone: "" };
  }
  const bigLines = data.page1
    .map((l) => ({ text: l.text.trim(), size: l.size }))
    .filter((l) => l.text)
    .sort((a, b) => b.size - a.size)
    .map((l) => l.text);
  return extractResumeDetails(data.text, data.info, bigLines);
};

module.exports = { readResume, extractResumeDetails };
