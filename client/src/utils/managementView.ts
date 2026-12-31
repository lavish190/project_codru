// Remembers how each person left the Management page (tab, task view, team filter and
// scroll positions), so it opens the same way next time. It is kept in this browser only,
// so a laptop and a phone each keep their own. The search text is left out on purpose: an
// old search would hide new leads.
import { activeId } from "./accounts";

const TABS = ["tasks", "pipeline", "split"] as const;
const TASK_VIEWS = ["list", "team", "status", "leads", "calendar"] as const;
const MAX_SCROLLS = 80; // old lead and date columns drop out

export type ManagementTab = (typeof TABS)[number];
export type TaskView = (typeof TASK_VIEWS)[number];
type Position = [left: number, top: number];

export interface ManagementView {
  tab: ManagementTab;
  taskView: TaskView;
  staff: { username: string; name: string } | null;
  scroll: Record<string, Position>;
}

const storageKey = () => `managementView:${activeId()}`;

export const readManagementView = (): ManagementView => {
  let saved: Partial<ManagementView> = {};
  try {
    saved = JSON.parse(localStorage.getItem(storageKey()) || "{}") || {};
  } catch { /* start fresh */ }
  return {
    tab: TABS.find((t) => t === saved.tab) || "tasks",
    taskView: TASK_VIEWS.find((v) => v === saved.taskView) || "list",
    staff: saved.staff?.username ? { username: saved.staff.username, name: saved.staff.name || saved.staff.username } : null,
    scroll: saved.scroll && typeof saved.scroll === "object" ? saved.scroll : {},
  };
};

export const saveManagementView = (change: Partial<ManagementView>) => {
  try {
    localStorage.setItem(storageKey(), JSON.stringify({ ...readManagementView(), ...change }));
  } catch { /* storage is full or blocked: the page still works */ }
};

/** Puts every [data-scroll] area inside `box` back where it was. */
export const restoreScroll = (box: HTMLElement) => {
  const { scroll } = readManagementView();
  box.querySelectorAll<HTMLElement>("[data-scroll]").forEach((el) => {
    const at = scroll[el.dataset.scroll || ""];
    // "instant", because the boards glide by default
    if (Array.isArray(at)) el.scrollTo({ left: at[0], top: at[1], behavior: "instant" });
  });
};

/** Saves the positions of the [data-scroll] areas inside `box` as they move. Returns a stop function. */
export const keepScroll = (box: HTMLElement | null) => {
  if (!box) return;
  const moved = new Map<string, Position>();
  let timer = 0;

  const store = () => {
    window.clearTimeout(timer);
    if (!moved.size) return;
    const { scroll } = readManagementView();
    moved.forEach((at, key) => {
      delete scroll[key]; // so the latest ones are last
      if (at[0] || at[1]) scroll[key] = at;
    });
    moved.clear();
    saveManagementView({ scroll: Object.fromEntries(Object.entries(scroll).slice(-MAX_SCROLLS)) });
  };

  const onScroll = (e: Event) => {
    const el = e.target;
    // Search results are shorter, so their positions don't replace the real ones
    if (box.dataset.searching || !(el instanceof HTMLElement) || !el.dataset.scroll) return;
    moved.set(el.dataset.scroll, [Math.round(el.scrollLeft), Math.round(el.scrollTop)]);
    window.clearTimeout(timer);
    timer = window.setTimeout(store, 200);
  };

  box.addEventListener("scroll", onScroll, true); // scroll events don't bubble
  window.addEventListener("pagehide", store);
  return () => {
    box.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("pagehide", store);
    store();
  };
};
