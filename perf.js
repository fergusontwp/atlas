// The public release's perf.js (PROJECT_SUMMARY section 68). The performance measurer (perf.js, perfCore.js, perfHud.js,
// perfScenarios.js, perfConfig.js) is private and never published: tools/export_public.py writes this file in its place,
// under the name perf.js, so the app's calls (perf.count, perf.time, perf.tag, perf.mark, perf.span, perf.attach, and
// app.js's startup hooks) still resolve, and do nothing. Here: no recording, no ?perf=1, no HUD, no console API, no
// imports. Keep its exports in step with perf.js's (export_public.py checks every name the app imports from perf.js).
const noop = () => {};
const passThrough = (_name, fn) => fn();

export const perf = {
  on: false,
  mark: noop,
  count: noop,
  time: passThrough,
  tag: passThrough,
  span: () => noop,
  attach: noop,
  api: Object.freeze({ flagged: false }),
};

export function watchStartup() {}
export function watchFirstDraw() {}
export function watchStartupIdle() {}
