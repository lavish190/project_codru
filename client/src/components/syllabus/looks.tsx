// How the Explorer looks: every subject, class, job and group has its own marker drawing, in the three
// colours of Habu's pens. The words in `find` are what a tap on it looks for in the library.
import type { ComponentType } from "react";
import type { LibraryItem } from "./api";
import DOODLES from "./doodles.json";

type Icon = ComponentType<{ className?: string }>;
export interface Look { icon: Icon; color: string }
interface Idea extends Look { name: string; find?: string }

const blue = "text-brand-blue", orange = "text-brand-orange", ink = "text-ink";
const PENS = [blue, orange, ink];

// Drawn by hand: the lines (stroked), and what is coloured in, a little beside the lines
const drawn = Object.fromEntries(Object.entries(DOODLES).map(([name, [lines, inside]]) => [name, ({ className }) => (
  <svg viewBox="0 0 96 96" className={`${className} overflow-visible`} fill="none" stroke="currentColor" strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {inside && <path d={inside} fill="currentColor" stroke="none" opacity={0.16} transform="translate(4 4)" />}
    <path d={lines} />
  </svg>
)])) as Record<keyof typeof DOODLES, Icon>;

// Letters or numbers instead of a picture, always inside the drawing's square. A space starts a second line.
const text = (value: string): Icon => {
  const lines = value.split(" ");
  const size = Math.min(21, 32 / Math.max(...lines.map((line) => line.length)));
  return ({ className }) => (
    <svg viewBox="0 0 24 24" className={`${className} font-hand`} aria-hidden="true">
      {lines.map((line, i) => <text key={i} x="12" y={12 + (i - (lines.length - 1) / 2) * size} dy="0.36em" textAnchor="middle" fontSize={size} fontWeight="700" fill="currentColor">{line}</text>)}
    </svg>
  );
};

/** A drawing. Its size comes from the class, e.g. "w-20". */
export const Doodle = ({ look: { icon: Icon, color }, className = "w-12" }: { look: Look; className?: string }) => (
  <Icon className={`block shrink-0 aspect-square ${color} ${className}`} />
);

const ideas = (list: [name: string, drawing: keyof typeof DOODLES, find?: string][]): Idea[] =>
  list.map(([name, drawing, find], i) => ({ name, find, icon: drawn[drawing], color: PENS[i % PENS.length] }));

export const SUBJECTS = ideas([
  ["Maths", "pi"], ["Physics", "atom"], ["Chemistry", "flask-conical"], ["Biology", "leaf"], ["Computers", "laptop", "Computer science"], ["English", "book-open-text"],
  ["Hindi", "hindi"], ["History", "hourglass"], ["Geography", "globe"], ["Economics", "trending-up"], ["Accounts", "receipt-indian-rupee"], ["Psychology", "brain"],
]);

// Smaller, under the subjects
export const TASTERS = ideas([
  ["Animals", "paw-print"], ["Music", "music"], ["Magnets", "magnet"], ["Solar system", "rocket"], ["Painting", "palette"], ["Weather", "cloud-sun"], ["Genetics", "dna"],
]);

// The books on the shelf. `short` is on the back of the book.
const BOOKS = ["bg-brand-orange text-white h-[76%]", "bg-brand-blue text-white h-[82%]", "bg-[#f3c37a] text-ink h-[91%]", "bg-[#4d9a52] text-white h-[84%]", "bg-[#8fc0e6] text-ink h-[95%]", "bg-[#c75f12] text-white h-[88%]"];
export const CLASSES: (Idea & { short: string; book: string })[] = Array.from({ length: 14 }, (_, i) => {
  const short = ["LKG", "UKG"][i] || String(i - 1);
  return { name: ["LKG", "UKG"][i] || `Class ${short}`, short, icon: text(short), color: PENS[i % PENS.length], book: BOOKS[i % BOOKS.length] };
});

// Found through the descriptions in the library ("To become a doctor or dentist: ...")
export const JOBS = ideas([
  ["Doctor", "stethoscope"], ["Engineer", "hard-hat"], ["Scientist", "microscope"], ["Pilot", "plane"], ["Chef", "chef-hat"], ["Designer", "palette"], ["Police officer", "siren"],
  ["Lawyer", "scale"], ["Teacher", "presentation"], ["Architect", "drafting-compass"], ["Army officer", "medal"], ["IAS officer", "landmark"], ["Banker", "piggy-bank"], ["Chartered accountant", "calculator"],
]);

const QUESTION: Record<string, string> = {
  "Photosynthesis": "How do plants make food?", "Solar system": "What is out there in space?", "Volcanoes": "Why do volcanoes erupt?", "Human body": "How does my body work?",
  "Magnets": "Why do magnets pull?", "Money": "Where does money come from?", "Constitution": "Who makes the rules?", "Trigonometry": "How tall is that tower?",
};
export const QUESTIONS = ideas([
  ["Photosynthesis", "sprout"], ["Solar system", "orbit"], ["Volcanoes", "flame"], ["Human body", "heart-pulse"], ["Magnets", "magnet"], ["Money", "coins"], ["Constitution", "scroll-text"], ["Trigonometry", "tower-control"],
]).map((idea) => ({ ...idea, question: QUESTION[idea.name] }));

/** The tile that looks for these words: its page has the same icon */
export const tileFor = (words: string): (Look & { title: string; text: string }) | null => {
  const typed = words.trim().toLowerCase();
  const tile = (list: Idea[]) => list.find((idea) => (idea.find || idea.name).toLowerCase() === typed);
  const question = QUESTIONS.find((idea) => idea.name.toLowerCase() === typed);
  if (question) return { ...question, title: question.question, text: question.name };
  const job = tile(JOBS);
  if (job) return { ...job, title: job.name, text: "What takes you there" };
  const idea = tile(SUBJECTS) || tile(TASTERS);
  if (idea) return { ...idea, title: idea.name, text: "Everywhere it is taught" };
  const year = tile(CLASSES);
  return year ? { ...year, title: year.name, text: "What you learn, and what you can prepare for" } : null;
};

// What someone can do when they don't choose from the library
export const WAYS = { explore: { icon: drawn.compass, color: ink }, create: { icon: drawn.pencil, color: orange }, bring: { icon: drawn["cloud-download"], color: blue } };

const GROUPS: Record<string, Look> = {
  "NIOS": { icon: drawn.school, color: blue }, "CBSE": { icon: drawn["book-open-text"], color: orange }, "ICSE": { icon: drawn["scroll-text"], color: ink }, "Cambridge (IGCSE)": { icon: drawn.globe, color: orange }, "School entrance": { icon: drawn["door-open"], color: ink }, "Olympiads": { icon: drawn.trophy, color: orange },
  "Engineering": { icon: drawn.cog, color: blue }, "Medical and science": { icon: drawn.stethoscope, color: orange }, "State entrance tests": { icon: drawn["map-pinned"], color: blue },
  "College entrance": { icon: drawn["graduation-cap"], color: ink }, "Commerce": { icon: drawn.calculator, color: orange }, "Study abroad": { icon: drawn.plane, color: blue }, "Defence": { icon: drawn.shield, color: ink },
  "UPSC and state services": { icon: drawn.landmark, color: orange }, "Government jobs": { icon: drawn["briefcase-business"], color: blue }, "Teaching": { icon: drawn.presentation, color: orange },
};
export const groupLook = (group: string): Look => GROUPS[group] || { icon: drawn.shapes, color: blue };

// A subject by the words in its name; the first line that fits counts
const SUBJECT_WORDS = ([
  ["geometry", "triangle-right"], ["statistics", "chart-pie"], ["arithmetic|numerical|quantitative", "calculator"], ["math|algebra|number theory|combinatorics", "pi"], ["physics", "atom"], ["chemistry", "flask-conical"],
  ["account|cost", "receipt-indian-rupee"], ["financ|money", "piggy-bank"], ["econom", "trending-up"], ["law|legal", "scale"], ["zoology|animal", "paw-print"], ["agriculture", "tractor"], ["botany", "sprout"],
  ["environment|nature|evs", "trees"], ["biology", "leaf"], ["astronomy|space", "telescope"], ["data entry|typing", "keyboard"], ["computer|informatics|information|coding", "laptop"],
  ["hindi|sanskrit|indian language", "hindi"], ["languages|language [12]|local language", "languages"], ["listening", "headphones"], ["speaking", "mic"], ["interview|situation", "messages-square"],
  ["management", "handshake"], ["business|commerce", "briefcase-business"], ["psychology|feelings|personal|child", "brain"], ["histor|heritage|tradition|culture", "hourglass"], ["geology", "mountain"],
  ["geograph|world|global", "globe"], ["sociology|anthropology|social stud", "users-round"], ["politic|civics", "vote"], ["civil engineering|planning", "building"], ["social|public", "landmark"],
  ["music|guitar|piano", "music"], ["perform|drama|theatre", "drama"], ["arts?\\b|paint|draw|creative|design", "palette"], ["medical science|health", "stethoscope"], ["physical|sport|yoga", "dumbbell"],
  ["home science|cook", "cooking-pot"], ["science", "microscope"], ["electric", "zap"], ["mechanic", "wrench"], ["engineering|robot", "cog"], ["writing|essay|descriptive", "pencil"],
  ["english|reading|literature|verbal|language|comprehension", "book-open-text"], ["philosophy|ethics", "lightbulb"], ["mass|media|communication", "megaphone"], ["knowledge|awareness|current|general studies", "newspaper"],
  ["reasoning|logic|intelligence|mental|aptitude|ability|judg|decision", "puzzle"], ["paper|part|section|phase|practice|test", "clipboard-list"],
] as [string, keyof typeof DOODLES][]).map(([words, drawing], i) => ({ find: new RegExp(`\\b(${words})`, "i"), icon: drawn[drawing], color: PENS[i % PENS.length] }));
export const subjectLook = (title: string): Look => SUBJECT_WORDS.find(({ find }) => find.test(title)) || { icon: drawn["book-open"], color: blue };

const looks = new Map<string, Look>();

/** Classes show their number, exams the icon of their group */
export const syllabusLook = ({ name, category }: Pick<LibraryItem, "name" | "category">): Look => {
  const key = `${category}|${name}`;
  if (!looks.has(key)) {
    const [, small, from, to] = /^(?:\S+ )?(?:(LKG|UKG)|(?:Class|Grade) (\d+)(?: and (\d+))?)\b/.exec(name) || []; // "ISC Class 11"
    const look = groupLook(category);
    looks.set(key, small || from ? { ...look, icon: text(small || (to ? `${from}- ${to}` : from)) } : look);
  }
  return looks.get(key)!;
};
