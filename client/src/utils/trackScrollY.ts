// Keeps the window's scroll spot in `ref` so a page can put it back after Back.
// While the next page loads, React hides the old page and the browser jumps to the top of the
// now-short window. That jump is not the user scrolling, so it is skipped: a move up that lands
// exactly at the new bottom of the page.
export const trackScrollY = (ref: { current: number }) => {
  const onScroll = () => {
    const y = window.scrollY;
    const bottom = document.documentElement.scrollHeight - window.innerHeight;
    if (y < ref.current && y >= bottom - 2) return;
    ref.current = y;
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  return () => window.removeEventListener("scroll", onScroll);
};
