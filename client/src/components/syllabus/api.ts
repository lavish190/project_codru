// Everything the Syllabus Tracker asks the server for (server/router/syllabusRoutes.js).
// The login token is added by utils/apiAuth.ts.

export interface Topic {
  _id: string;
  title: string;
  parentId: string | null;
  done?: boolean;
  doubt?: boolean;
  custom?: boolean; // added by the person, not in the library
  library?: boolean;
  libraryTitle?: string; // the library's own name, when the person renamed it
}

export interface RemovedTopic { _id: string; title: string; path: string; level: number }

export interface Syllabus {
  _id: string;
  name: string;
  library: { _id: string; name: string; category: string } | null;
  shared: boolean;
  shareId: string | null;
  givenBy: string;
  copiedFrom: string;
  lastActivity: string | null;
  topics: Topic[];
  removed: RemovedTopic[];
}

// What the signed-in person may do with this person's syllabuses
export interface Access { self: boolean; view: boolean; edit: boolean; tick: boolean; solve: boolean; share: boolean }
export interface Person { username: string; name: string; photo?: string }
export interface SyllabusList { owner: Person; access: Access; syllabuses: Syllabus[] }

export interface LibraryItem {
  _id: string; name: string; category: string; description: string; pickSubjects: boolean;
  contents: string[]; // the names of its subjects
  subjects: number; topics: number; mine: string | null;
}
export interface LibrarySyllabus {
  _id: string; name: string; category: string; description: string; pickSubjects: boolean;
  topics: Topic[]; removed: RemovedTopic[];
}
// A search in the whole library: every syllabus that has the topic, and where. `named`: the ids of
// syllabuses that are called this. `share` is how much of the typed text was found in topics (1 = all
// of it); `exact`: some topic has just this name.
export interface FoundTopic { _id: string; title: string; path: string[]; inside: number; contents: string[] } // contents: the first names inside it
export interface FoundIn { _id: string; name: string; category: string; count: number; topics: FoundTopic[] }
export interface Found { share: number; exact: boolean; named: string[]; results: FoundIn[] }
export interface LibraryFields { name: string; category: string; description: string; pickSubjects: boolean }

export interface Outline { title: string; children: Outline[] }
export type ImportMode = "add" | "match";
export interface ImportCounts { added: number; restored: number; removed: number; kept: number }

// A syllabus to copy: from the library, from a share link, or someone's own
export type Source = { libraryId: string } | { shareId: string } | { syllabusId: string };
export interface AddResult { result: "added" | "updated" | "already"; added: number; syllabusId: string; name: string }
export interface GiveResult { username: string; name: string; result: AddResult["result"]; added: number; syllabusId: string }

export interface DoubtMark { syllabusId: string; topicId: string }
export interface ClassDoubt {
  key: string; title: string; subject: string; chapter: string; count: number;
  students: (Person & { since: string | null; marks: DoubtMark[] })[];
}
export interface ClassStudent extends Person {
  syllabuses: { _id: string; name: string; total: number; completed: number; percent: number; openDoubts: number; lastActivity: string | null }[];
  total: number; completed: number; percent: number; openDoubts: number; lastActivity: string | null;
}
export interface Insights { students: ClassStudent[]; doubts: ClassDoubt[] }

export interface TopicUpdate { id: string; status?: "completed" | "not_started"; hasDoubt?: boolean }

// 403 = not yours to see, 404 = gone; 0 = no answer from the server
export const statusOf = (err: unknown) => (err as { status?: number })?.status || 0;

const BASE = `${import.meta.env.VITE_API}dashboard/tracker/`;

const call = async <T>(method: string, path: string, body?: unknown, keepalive = false): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      keepalive,
      ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error("Couldn't connect. Please check your internet and try again.");
  }
  const data = await res.json().catch(() => null);
  if (res.ok && data) return data as T;
  // No JSON: the app was updated a few minutes before the server
  throw Object.assign(new Error(data?.error || "The tracker is being updated. Please try again in a few minutes."), { status: data ? res.status : 0 });
};

const id = encodeURIComponent;

// The builder edits a person's syllabus and a library syllabus with the same calls
export interface TopicApi<T> {
  addTopics: (topics: (string | Outline)[], parentId?: string | null) => Promise<{ syllabus: T; counts: ImportCounts }>;
  renameTopic: (topicId: string, title: string) => Promise<{ syllabus: T }>;
  removeTopic: (topicId: string) => Promise<{ syllabus: T }>;
  reorder: (parentId: string | null, ids: string[]) => Promise<{ syllabus: T }>;
  restore: (ids?: string[]) => Promise<{ syllabus: T; restored: number }>;
  previewImport: (topics: Outline[], mode: ImportMode) => Promise<{ counts: ImportCounts }>;
  importTopics: (topics: Outline[], mode: ImportMode) => Promise<{ syllabus: T; counts: ImportCounts }>;
}

const topicApi = <T>(path: string): TopicApi<T> => ({
  addTopics: (topics, parentId = null) => call("POST", `${path}/topics`, { topics, parentId }),
  renameTopic: (topicId, title) => call("PUT", `${path}/topics/${id(topicId)}`, { title }),
  removeTopic: (topicId) => call("DELETE", `${path}/topics/${id(topicId)}`),
  reorder: (parentId, ids) => call("PUT", `${path}/order`, { parentId, ids }),
  restore: (ids) => call("POST", `${path}/restore`, { ids }),
  previewImport: (topics, mode) => call("POST", `${path}/import`, { topics, mode, preview: true }),
  importTopics: (topics, mode) => call("POST", `${path}/import`, { topics, mode }),
});

export const syllabusTopics = (syllabusId: string) => topicApi<Syllabus>(`syllabuses/${id(syllabusId)}`);
export const libraryTopics = (libraryId: string) => topicApi<LibrarySyllabus>(`library/${id(libraryId)}`);

export const syllabusApi = {
  list: (username: string) => call<SyllabusList>("GET", `syllabuses?username=${id(username)}`),
  create: (name: string, topics: Outline[] = [], username?: string) => call<{ syllabus: Syllabus }>("POST", "syllabuses", { name, topics, username }),
  rename: (syllabusId: string, name: string) => call<{ syllabus: Syllabus }>("PUT", `syllabuses/${id(syllabusId)}`, { name }),
  remove: (syllabusId: string) => call<{ deleted: boolean }>("DELETE", `syllabuses/${id(syllabusId)}`),
  setSharing: (syllabusId: string, shared: boolean) => call<{ shared: boolean; shareId: string | null }>("PUT", `syllabuses/${id(syllabusId)}/sharing`, { shared }),
  saveProgress: (syllabusId: string, updates: TopicUpdate[], keepalive = false) =>
    call<{ saved: number }>("PUT", `syllabuses/${id(syllabusId)}/progress`, { updates }, keepalive),

  add: (source: Source, subjects?: string[]) => call<AddResult>("POST", "add", { ...source, subjects }),
  give: (source: Source, students: string[], subjects?: string[]) => call<{ results: GiveResult[] }>("POST", "give", { ...source, students, subjects }),

  shared: (shareId: string) => call<{ syllabus: { name: string; by: string; updatedAt: string; topics: Topic[] }; mine: boolean }>("GET", `shared/${id(shareId)}`),
  sharedBy: (username: string) => call<{ by: string; syllabuses: { shareId: string; name: string; subjects: number; topics: number }[] }>("GET", `shared-by/${id(username)}`),

  insights: () => call<Insights>("GET", "insights"),
  solve: (marks: DoubtMark[]) => call<{ solved: boolean }>("POST", "insights/solve", { marks }),
  scan: (files: { mimeType: string; data: string }[]) => call<{ topics: Outline[] }>("POST", "scan", { files }),
};

export const libraryApi = {
  list: () => call<{ syllabuses: LibraryItem[] }>("GET", "library"),
  // takenBy: you and your students who already have it (missing until the server has this version)
  open: (libraryId: string) => call<{ syllabus: LibrarySyllabus; mine: string | null; takenBy?: string[] }>("GET", `library/${id(libraryId)}`),
  search: (words: string, not = "") => call<Found>("GET", `library/search?q=${id(words)}${not && `&not=${id(not)}`}`),
  // Admins only
  create: (fields: LibraryFields & { topics?: Outline[]; syllabusId?: string }) => call<{ syllabus: LibrarySyllabus }>("POST", "library", fields),
  update: (libraryId: string, fields: Partial<LibraryFields>) => call<{ syllabus: LibrarySyllabus }>("PUT", `library/${id(libraryId)}`, fields),
  remove: (libraryId: string) => call<{ deleted: boolean }>("DELETE", `library/${id(libraryId)}`),
};

export const myUsername = () => localStorage.getItem("Username") || "";
export const shareUrl = (shareId: string) => `${window.location.origin}/syllabus/${shareId}`;
