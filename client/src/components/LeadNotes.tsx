import { Fragment } from "react";

interface Part { question?: string; text: string }

const AD_FORM = /^(Facebook|Instagram) ad form, /;
const WEBSITE_NOTE = /^Website message, /; // an older note below the form

// A saved note is plain text. Under an "ad form" line, each question has its answer on the
// next line (server/utils/leadSync.js); the first leads had both on one line.
const parseNotes = (notes: string): Part[] => {
  const parts: Part[] = [];
  let inForm = false;
  for (const block of notes.split(/\n\s*\n/)) {
    const [first, ...rest] = block.split("\n");
    if (AD_FORM.test(first)) {
      inForm = !rest.length;
      parts.push({ text: first });
      for (const line of rest) {
        const [, question, answer] = line.match(/^(.*\?|[^:]*:)\s+(.+)$/) || [];
        parts.push(answer ? { question, text: answer } : { text: line });
      }
    } else if (inForm && rest.length && /[?:]\s*$/.test(first) && !WEBSITE_NOTE.test(first)) {
      parts.push({ question: first, text: rest.join("\n") });
    } else {
      inForm = false;
      parts.push({ text: block });
    }
  }
  return parts;
};

/** A lead's notes, with the answers from an ad form in bold. `compact` leaves out the blank lines. */
const LeadNotes = ({ notes, compact = false }: { notes: string; compact?: boolean }) => (
  <>
    {parseNotes(notes).map((part, i) => (
      <Fragment key={i}>
        {i > 0 && (compact ? "\n" : "\n\n")}
        {part.question ? <>{part.question}{"\n"}<strong className="font-bold text-slate-900">{part.text}</strong></> : part.text}
      </Fragment>
    ))}
  </>
);

export default LeadNotes;
