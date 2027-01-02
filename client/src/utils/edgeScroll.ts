// While a card is dragged, holding it near the edge of a board slides the board that way,
// so a column that is out of sight can be reached in one go. Past the edge works too. The
// closer to the edge, the faster. Lists that scroll up and down move in the same way when
// `upDown` is on. (The browser does this by itself only in the last few pixels.)

const SIDE_ZONE = 120; // px from the edge where it starts; less on narrow boards
const UP_DOWN_ZONE = 70;
const SLOW = 160; // px per second
const FAST = 1500;
const PAST_EDGE = 80; // how far outside the board still counts
const LOST_MS = 600; // no word from the browser for this long: the card left the window

/** -1 to 1: which way and how hard, for a pointer at `at` between `start` and `end` */
const pull = (at: number, start: number, end: number, zone: number) => {
  if (at < start - PAST_EDGE || at > end + PAST_EDGE) return 0;
  const size = Math.min(zone, (end - start) * 0.2);
  const before = (start + size - at) / size;
  const after = (at - (end - size)) / size;
  if (before > 0) return -Math.min(1, before);
  return after > 0 ? Math.min(1, after) : 0;
};

const speed = (force: number) => Math.sign(force) * (SLOW + (FAST - SLOW) * force * force);

/** Call when a drag starts inside `box`. It stops by itself when the drag ends. */
export const edgeScroll = (box: HTMLElement, from: { clientX: number; clientY: number }, { upDown = false } = {}) => {
  const areas = [...box.querySelectorAll<HTMLElement>("[data-scroll]")];
  const boards = areas.filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "hidden");
  const lists = upDown ? areas.filter((el) => el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== "hidden") : [];

  let x = from.clientX, y = from.clientY;
  let heardAt = 0, lastFrame = 0, frame = 0;
  let moved = false; // a card picked up near an edge must not slide the board at once

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const seconds = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    if (!moved || performance.now() - heardAt > LOST_MS) return;

    for (const el of boards) {
      const edge = el.getBoundingClientRect();
      if (y < edge.top || y > edge.bottom) continue;
      const force = pull(x, edge.left, edge.right, SIDE_ZONE);
      // "instant", because the boards glide by default
      if (force) { el.scrollBy({ left: speed(force) * seconds, behavior: "instant" }); break; }
    }
    for (const el of lists) {
      const edge = el.getBoundingClientRect();
      if (x < edge.left || x > edge.right) continue;
      const force = pull(y, edge.top, edge.bottom, UP_DOWN_ZONE);
      if (force) { el.scrollBy({ top: speed(force) * seconds, behavior: "instant" }); break; }
    }
  };

  const onDragOver = (e: DragEvent) => {
    x = e.clientX;
    y = e.clientY;
    heardAt = performance.now();
    moved ||= Math.hypot(x - from.clientX, y - from.clientY) > 24;
  };

  const stop = () => {
    cancelAnimationFrame(frame);
    document.removeEventListener("dragover", onDragOver, true);
    document.removeEventListener("drop", stop, true);
    document.removeEventListener("dragend", stop, true);
  };

  document.addEventListener("dragover", onDragOver, true);
  document.addEventListener("drop", stop, true);
  document.addEventListener("dragend", stop, true);
  frame = requestAnimationFrame((now) => { lastFrame = now; tick(now); });
};
