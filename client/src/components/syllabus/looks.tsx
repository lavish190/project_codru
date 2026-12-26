// How the Explorer looks: every subject, class, job and group has its own icon and colour, like the
// apps on a phone. The words in `find` are what a tap on it looks for in the library.
import type { ComponentType } from "react";
import {
  Atom, BookOpen, BookOpenText, Brain, BriefcaseBusiness, Calculator, ChefHat, CloudDownload, CloudSun, Coins, Cog, Compass, CookingPot, Dna, DoorOpen, DraftingCompass, Dumbbell, FlaskConical, Flame, Globe,
  GraduationCap, HardHat, Headphones, HeartPulse, Hourglass, Landmark, Languages, Laptop, Leaf, Lightbulb, Magnet, MapPinned, Medal, MessagesSquare, Mic, Microscope, Music, Newspaper, Orbit,
  Palette, PawPrint, Pi, PiggyBank, Plane, Plus, Presentation, Puzzle, ReceiptIndianRupee, Rocket, Scale, School, ScrollText, Shapes, Shield, Siren, Sprout, Stethoscope, Telescope, TowerControl,
  TrendingUp, Trophy, UsersRound,
} from "lucide-react";
import type { LibraryItem } from "./api";

type Icon = ComponentType<{ className?: string; strokeWidth?: number }>;
export interface Look { icon: Icon; color: string }
interface Idea extends Look { name: string; find?: string }

// Light at the top, like app icons
const vivid = (colors: string) => `bg-linear-to-b text-white ${colors}`;
const blue = vivid("from-sky-400 to-blue-600 shadow-blue-600/30");
const indigo = vivid("from-indigo-400 to-indigo-600 shadow-indigo-600/30");
const violet = vivid("from-violet-400 to-violet-600 shadow-violet-600/30");
const pink = vivid("from-fuchsia-400 to-pink-600 shadow-pink-600/30");
const red = vivid("from-rose-400 to-red-500 shadow-red-500/30");
const orange = vivid("from-orange-400 to-orange-600 shadow-orange-600/30");
const yellow = vivid("from-amber-300 to-amber-500 shadow-amber-500/30");
const lime = vivid("from-lime-400 to-green-600 shadow-green-600/30");
const green = vivid("from-emerald-400 to-emerald-600 shadow-emerald-600/30");
const teal = vivid("from-teal-400 to-teal-600 shadow-teal-600/30");
const cyan = vivid("from-cyan-400 to-sky-600 shadow-sky-600/30");
const slate = vivid("from-slate-500 to-slate-700 shadow-slate-700/30");

// A letter or a number instead of a picture
const text = (value: string): Icon => ({ className }) => (
  <svg viewBox="0 0 24 24" className={`${className} font-display overflow-visible`} aria-hidden="true">
    <text x="12" y="12" dy="0.36em" textAnchor="middle" fontSize={value.length > 2 ? 14 : 22} fontWeight="700" fill="currentColor">{value}</text>
  </svg>
);

/** An app icon. Its size comes from the class, e.g. "w-20". */
export const AppIcon = ({ look: { icon: Icon, color }, className = "w-12" }: { look: Look; className?: string }) => (
  <span className={`relative flex items-center justify-center shrink-0 aspect-square rounded-[26%] ${color} shadow-lg after:absolute after:inset-0 after:rounded-[inherit] after:inset-shadow-[0_1px_1px_rgb(255_255_255/0.4)] ${className}`}>
    <Icon className="w-[52%] h-[52%]" strokeWidth={1.8} />
  </span>
);

export const SUBJECTS: Idea[] = [
  { name: "Maths", icon: Pi, color: blue }, { name: "Physics", icon: Atom, color: violet }, { name: "Chemistry", icon: FlaskConical, color: teal },
  { name: "Biology", icon: Leaf, color: lime }, { name: "Computers", find: "Computer science", icon: Laptop, color: slate }, { name: "English", icon: BookOpenText, color: red },
  { name: "Hindi", icon: text("अ"), color: orange }, { name: "History", icon: Hourglass, color: yellow }, { name: "Geography", icon: Globe, color: cyan },
  { name: "Economics", icon: TrendingUp, color: green }, { name: "Accounts", icon: ReceiptIndianRupee, color: indigo }, { name: "Psychology", icon: Brain, color: pink },
];

// Above the headline
export const TASTERS: Idea[] = [
  { name: "Animals", icon: PawPrint, color: orange }, { name: "Music", icon: Music, color: pink }, { name: "Magnets", icon: Magnet, color: red },
  { name: "Solar system", icon: Rocket, color: indigo }, { name: "Painting", icon: Palette, color: yellow }, { name: "Weather", icon: CloudSun, color: cyan }, { name: "Genetics", icon: Dna, color: blue },
];

export const CLASSES: Idea[] = [
  "bg-fuchsia-100 text-fuchsia-600", "bg-rose-100 text-rose-600", "bg-orange-100 text-orange-600", "bg-amber-100 text-amber-600", "bg-yellow-100 text-yellow-600", "bg-lime-100 text-lime-600", "bg-green-100 text-green-600",
  "bg-emerald-100 text-emerald-600", "bg-teal-100 text-teal-600", "bg-cyan-100 text-cyan-600", "bg-sky-100 text-sky-600", "bg-blue-100 text-blue-600", "bg-indigo-100 text-indigo-600", "bg-violet-100 text-violet-600",
].map((color, i) => ({ name: ["LKG", "UKG"][i] || `Class ${i - 1}`, icon: text(["LKG", "UKG"][i] || String(i - 1)), color }));

// Found through the descriptions in the library ("To become a doctor or dentist: ...")
export const JOBS: Idea[] = [
  { name: "Doctor", icon: Stethoscope, color: vivid("from-rose-500 to-rose-700") }, { name: "Engineer", icon: HardHat, color: vivid("from-amber-500 to-orange-700") },
  { name: "Scientist", icon: Microscope, color: vivid("from-violet-500 to-violet-700") }, { name: "Pilot", icon: Plane, color: vivid("from-sky-500 to-sky-700") },
  { name: "Chef", icon: ChefHat, color: vivid("from-red-500 to-red-700") }, { name: "Designer", icon: Palette, color: vivid("from-fuchsia-500 to-fuchsia-700") },
  { name: "Police officer", icon: Siren, color: vivid("from-blue-600 to-blue-800") }, { name: "Lawyer", icon: Scale, color: vivid("from-stone-500 to-stone-700") },
  { name: "Teacher", icon: Presentation, color: vivid("from-emerald-500 to-emerald-700") }, { name: "Architect", icon: DraftingCompass, color: vivid("from-cyan-600 to-cyan-800") },
  { name: "Army officer", icon: Medal, color: vivid("from-green-600 to-green-800") }, { name: "IAS officer", icon: Landmark, color: vivid("from-indigo-500 to-indigo-700") },
  { name: "Banker", icon: PiggyBank, color: vivid("from-pink-500 to-pink-700") }, { name: "Chartered accountant", icon: Calculator, color: vivid("from-teal-500 to-teal-700") },
];

export const QUESTIONS: (Idea & { question: string })[] = [
  { question: "How do plants make food?", name: "Photosynthesis", icon: Sprout, color: lime }, { question: "What is out there in space?", name: "Solar system", icon: Orbit, color: indigo },
  { question: "Why do volcanoes erupt?", name: "Volcanoes", icon: Flame, color: red }, { question: "How does my body work?", name: "Human body", icon: HeartPulse, color: pink },
  { question: "Why do magnets pull?", name: "Magnets", icon: Magnet, color: slate }, { question: "Where does money come from?", name: "Money", icon: Coins, color: yellow },
  { question: "Who makes the rules?", name: "Constitution", icon: ScrollText, color: orange }, { question: "How tall is that tower?", name: "Trigonometry", icon: TowerControl, color: cyan },
];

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
export const WAYS = { explore: { icon: Compass, color: orange }, create: { icon: Plus, color: blue }, bring: { icon: CloudDownload, color: green } };

const GROUPS: Record<string, Look> = {
  "NIOS": { icon: School, color: blue }, "Cambridge (IGCSE)": { icon: Globe, color: violet }, "School entrance": { icon: DoorOpen, color: orange }, "Olympiads": { icon: Trophy, color: yellow },
  "Engineering": { icon: Cog, color: slate }, "Medical and science": { icon: Stethoscope, color: red }, "State entrance tests": { icon: MapPinned, color: green },
  "College entrance": { icon: GraduationCap, color: indigo }, "Commerce": { icon: Calculator, color: teal }, "Study abroad": { icon: Plane, color: cyan }, "Defence": { icon: Shield, color: lime },
  "UPSC and state services": { icon: Landmark, color: orange }, "Government jobs": { icon: BriefcaseBusiness, color: blue }, "Teaching": { icon: Presentation, color: pink },
};
export const groupLook = (group: string): Look => GROUPS[group] || { icon: Shapes, color: slate };

// A subject by the words in its name; the first line that fits counts
const SUBJECT_WORDS = ([
  ["math|arithmetic|algebra|geometry|number theory|combinatorics|numerical|quantitative|statistics", Pi, blue], ["physics", Atom, violet], ["chemistry", FlaskConical, teal],
  ["account|cost", ReceiptIndianRupee, indigo], ["econom|financ|money", TrendingUp, green], ["law|legal", Scale, slate], ["zoology|animal", PawPrint, orange],
  ["biology|botany|agriculture|environment|nature|evs", Leaf, lime], ["astronomy|space", Telescope, indigo], ["computer|informatics|information|data entry|typing|coding", Laptop, slate],
  ["hindi|sanskrit|indian language", text("अ"), orange], ["languages|language [12]|local language", Languages, cyan], ["listening", Headphones, violet], ["speaking", Mic, pink],
  ["interview|situation", MessagesSquare, green], ["business|management|commerce", BriefcaseBusiness, blue], ["psychology|feelings|personal|child", Brain, pink],
  ["histor|heritage|tradition|culture", Hourglass, yellow], ["geograph|geology|world|global", Globe, cyan], ["sociology|anthropology|social stud", UsersRound, orange],
  ["politic|civics|social|public|planning", Landmark, orange], ["music|guitar|piano", Music, pink], ["arts?\\b|paint|draw|creative|design|perform", Palette, yellow],
  ["medical science|health", Stethoscope, red], ["physical|sport|yoga", Dumbbell, orange], ["home science|cook", CookingPot, orange], ["science", Microscope, teal],
  ["engineering|electric|mechanic|robot", Cog, slate], ["english|reading|writing|literature|verbal|language|comprehension", BookOpenText, red], ["philosophy|ethics|essay", Lightbulb, yellow],
  ["knowledge|awareness|current|general studies|media|communication", Newspaper, cyan], ["reasoning|logic|intelligence|mental|aptitude|ability|judg|decision", Puzzle, indigo],
] as [string, Icon, string][]).map(([words, icon, color]) => ({ find: new RegExp(`\\b(${words})`, "i"), icon, color }));
export const subjectLook = (title: string): Look => SUBJECT_WORDS.find(({ find }) => find.test(title)) || { icon: BookOpen, color: blue };

const looks = new Map<string, Look>();

/** Classes show their number, exams the icon of their group */
export const syllabusLook = ({ name, category }: Pick<LibraryItem, "name" | "category">): Look => {
  const key = `${category}|${name}`;
  if (!looks.has(key)) {
    const [, small, from, to] = /\b(?:(LKG|UKG)|(?:Class|Grade) (\d+)(?: and (\d+))?)\b/.exec(name.startsWith(category.split(" ")[0]) ? name : "") || [];
    const look = groupLook(category);
    looks.set(key, small || from ? { ...look, icon: text(small || (to ? `${from}-${to}` : from)) } : look);
  }
  return looks.get(key)!;
};
