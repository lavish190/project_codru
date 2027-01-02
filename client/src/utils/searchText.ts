// Search for names the way people remember them. Many leads come in with an Instagram or
// Facebook username, so "shivani" has to find "Sh_ivan_i", "shi.vani_22" and "𝓢𝓱𝓲𝓿𝓪𝓷𝓲".

/** Lower case, plain letters: "Ａshā" becomes "asha" */
const plain = (text: string) =>
  text.normalize("NFKC").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");

/** Only the letters and numbers that are left: "Sh_ivan_i" becomes "shivani" */
const letters = (text: string) => plain(text).replace(/[^\p{L}\p{M}\p{N}]/gu, "");

export interface Searchable {
  /** Names, usernames, phone numbers, emails: dots, spaces and underscores inside them don't matter */
  names: (string | null | undefined)[];
  /** Longer text, searched word by word */
  notes?: (string | null | undefined)[];
}

const finder = (query: string) => {
  const typed = plain(query).trim();
  const whole = letters(query);
  const words = query.split(/\s+/).map(letters).filter(Boolean);

  return ({ names, notes = [] }: Searchable) => {
    if (!typed) return true;
    const inNames = names.map((n) => letters(n || ""));
    const inNotes = notes.map((n) => plain(n || ""));
    if (inNotes.some((n) => n.includes(typed))) return true;
    if (!whole) return names.some((n) => plain(n || "").includes(typed)); // only signs were typed
    if (inNames.some((n) => n.includes(whole))) return true;
    const noteWords = inNotes.flatMap((n) => n.split(/\s+/).map(letters));
    return words.every((w) => inNames.some((n) => n.includes(w)) || noteWords.some((n) => n.includes(w)));
  };
};

/** True when `word` is somewhere in `text` with at most one letter wrong, missing or extra */
const almostIn = (word: string, text: string) => {
  let row = Array.from({ length: word.length + 1 }, (_, i) => i);
  for (const letter of text) {
    const next = [0]; // a match may start anywhere in the text
    for (let i = 1; i <= word.length; i++) {
      next[i] = Math.min(row[i - 1] + (word[i - 1] === letter ? 0 : 1), row[i] + 1, next[i - 1] + 1);
    }
    if (next[word.length] <= 1) return true;
    row = next;
  }
  return false;
};

/**
 * The items that match what was typed. When nothing does, names that are one letter off
 * ("Shiwani", "Sivani") are shown instead of an empty page.
 */
export const searchItems = <T>(items: T[], query: string, of: (item: T) => Searchable): T[] => {
  if (!query.trim()) return items;
  const matches = finder(query);
  const found = items.filter((item) => matches(of(item)));
  const word = letters(query);
  if (found.length || word.length < 5 || /\d/.test(word)) return found;
  return items.filter((item) => of(item).names.some((n) => almostIn(word, letters(n || ""))));
};
