import { Fragment } from "react";
import { parseNotes } from "../utils/leadNotes";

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
