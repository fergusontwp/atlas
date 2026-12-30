// Left panel: only one block is open at a time. Opening a block collapses the others; any block can still be
// closed, so everything can be collapsed.
//
// calciteBlockExpand fires for programmatic changes as well as clicks (calciteBlockToggle only fires for clicks),
// so a block opened by code follows the same rule, and code that listens for calciteBlockCollapse (Measure, What's
// in this parcel) also runs when this rule closes a block. Closing a block only emits collapse events, never
// expand ones, so the rule can't loop.
//
// Its width is ACTIVITY_SEARCH.SIDEBAR_WIDTH (index.html has the same one until this runs).
import { ACTIVITY_SEARCH } from "./config.js";

export function setupSidebar() {
  document.documentElement.style.setProperty("--sidebar-width", `${ACTIVITY_SEARCH.SIDEBAR_WIDTH}px`);
  const blocks = [...document.querySelectorAll('calcite-shell-panel[slot="panel-start"] > calcite-panel > calcite-block')];

  const closeOthers = (keep) => {
    for (const block of blocks) if (block !== keep && block.expanded) block.expanded = false;
  };

  for (const block of blocks) {
    // The blocks nested inside Labels bubble the same event; only a top-level block's own counts.
    block.addEventListener("calciteBlockExpand", (event) => {
      if (event.target !== block) return;
      closeOthers(block);
      if (cover && !cover.open.includes(block)) revealSidebar(); // opened from outside the sidebar: it must be seen
    });
  }

  // Start state: if the markup opened several, the first (top to bottom) stays open.
  closeOthers(blocks.find((block) => block.expanded));
  return { blocks };
}

// ---- something else in the sidebar's place (the activity search's results, section 103)
//
// coverSidebar(el, { width, leave }): el lies over the blocks, which stay exactly as they are underneath: the open one,
// the scroll position, what was typed in them. They keep the width they had (so the scroll position holds), are hidden
// and can't take focus. The notice (#status) shows in el meanwhile
// (in its [data-notice], when it has one). uncoverSidebar() takes el away again. revealSidebar():
// a block was asked for by name (For you, the panel's Plans button, a workspace): whatever covers it leaves. Returns
// whether something did.
const SHELL = 'calcite-shell-panel[slot="panel-start"]';
let cover = null;
export function coverSidebar(el, { width, leave }) {
  if (cover) return;
  const shell = document.querySelector(SHELL), panel = shell.querySelector(":scope > calcite-panel"), status = document.getElementById("status");
  cover = { el, leave, shell, panel, status, home: status?.nextSibling, open: [...panel.querySelectorAll(":scope > calcite-block")].filter((b) => b.expanded), collapsed: !!shell.collapsed };
  slideSidebar(shell, () => {
    shell.style.setProperty("--sidebar-under-width", `${panel.offsetWidth}px`);
    shell.style.setProperty("--sidebar-cover-width", `${width}px`);
    shell.classList.add("covered");
    shell.collapsed = false;
    panel.inert = true;
    if (status) (el.querySelector("[data-notice]") ?? el).prepend(status);
    shell.append(el);
  });
}
export function uncoverSidebar() {
  if (!cover) return;
  const { el, shell, panel, status, home, collapsed } = cover;
  cover = null;
  slideSidebar(shell, () => {
    el.remove();
    if (status) panel.insertBefore(status, home?.parentElement === panel ? home : panel.firstChild);
    panel.inert = false;
    shell.collapsed = collapsed;
    shell.classList.remove("covered");
  });
}
export function revealSidebar() {
  if (!cover) return false;
  cover.leave();
  return true;
}

// ---- the change of width, in one move (ACTIVITY_SEARCH.SLIDE_MS)
//
// The map is resized once, not on every frame: during the move it keeps the larger of its two sizes, against the map
// area's right edge, and the sidebar's edge moves over it. resizeAlign "right" keeps the ground where it is on the
// screen. The view takes its element's size a frame later (its "resize" event): until then the element is moved by the
// difference (--map-late). The controls in the map's left corners keep their distance to the sidebar (--map-under).
const EASE = "cubic-bezier(0.2, 0, 0, 1)", CATCH_UP_MS = 500;
let moving = null; // the move under way: { stop }
let settled = Promise.resolve();
// resolves when the sidebar and the map have their new sizes
export async function sidebarSettled() { for (let seen = null; seen !== settled;) { seen = settled; await seen; } }

function slideSidebar(shell, change) {
  const host = document.getElementById("map-host"), map = host?.querySelector(":scope > arcgis-map"), view = map?.view;
  const from = shell.offsetWidth; // as it is now, a move under way included
  const wasCollapsed = !!shell.collapsed;
  moving?.stop();
  shell.classList.remove("sliding");
  shell.style.removeProperty("width");
  change();
  const to = shell.offsetWidth, still = matchMedia("(prefers-reduced-motion: reduce)").matches || !ACTIVITY_SEARCH.SLIDE_MS;
  const done = () => {
    shell.classList.remove("sliding");
    for (const name of ["width", ...(shell.classList.contains("covered") ? [] : ["--sidebar-under-width", "--sidebar-cover-width"])]) shell.style.removeProperty(name);
  };
  if (!view || from === to || wasCollapsed || shell.collapsed) { release(host, view); done(); return; }

  let stopped = false, animations = [];
  const mine = moving = { stop() { stopped = true; for (const a of animations) a.cancel(); } };
  const end = host.clientWidth, start = end + to - from, held = Math.max(start, end);
  const set = (name, px) => host.style.setProperty(name, `${px}px`);
  const controls = [...map.querySelectorAll(':scope > [slot$="-left"]')], under = (px) => { for (const el of controls) el.style.setProperty("--map-under", `${px}px`); };
  // the element's width is now `width`: until the view has it too, the element is moved by what is missing
  const resized = async (width) => {
    set("--map-late", width - view.width);
    if (width === view.width) return;
    await new Promise((resolve) => {
      const finish = () => { clearTimeout(timer); handle.remove(); set("--map-late", 0); resolve(); };
      const handle = view.on("resize", finish), timer = setTimeout(finish, CATCH_UP_MS);
    });
  };
  view.resizeAlign = "right";
  shell.style.width = `${from}px`;
  shell.classList.add("sliding");
  set("--map-held", held);
  under(held - start);
  host.classList.add("sliding");
  settled = (async () => {
    await resized(held);
    if (stopped) return;
    if (!still) {
      const options = { duration: ACTIVITY_SEARCH.SLIDE_MS, easing: EASE, fill: "forwards" };
      animations = [shell.animate([{ width: `${from}px` }, { width: `${to}px` }], options),
        ...controls.map((el) => el.animate([{ "--map-under": `${held - start}px` }, { "--map-under": `${held - end}px` }], options))];
      await Promise.all(animations.map((a) => a.finished)).catch(() => {});
      if (stopped) return;
    }
    done();
    set("--map-held", host.clientWidth);
    under(0);
    for (const a of animations) a.cancel();
    await resized(host.clientWidth);
    if (stopped) return;
    release(host, view);
    if (moving === mine) moving = null;
  })();
}
function release(host, view) {
  if (!host) return;
  host.classList.remove("sliding");
  for (const name of ["--map-held", "--map-late"]) host.style.removeProperty(name);
  for (const el of host.querySelectorAll('arcgis-map > [slot$="-left"]')) el.style.removeProperty("--map-under");
  if (view) view.resizeAlign = "center";
}
