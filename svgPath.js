// SVG path data to polygon rings, for drawing an icon's own outline as CIM geometry (the notes and contacts badges,
// section 63). Pure: no DOM and no SDK imports.
//
// pathRings(d, { steps }) parses the path commands (M L H V C S Q T A Z, absolute and relative), flattens curves and
// arcs into `steps` segments each, and returns the closed subpaths as rings [[x, y], ...]. cimRings(rings, { box }) turns
// SVG coordinates (y down, a box × box icon) into CIM marker coordinates centred on 0, 0 with y up, and orients each ring
// by how deep it sits inside the others (even depth: an outer ring, clockwise; odd: a hole, counter-clockwise), so an
// outline icon keeps its holes whatever fill rule the renderer uses.

const NUM = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g;

// tokens: commands and numbers in order
function tokens(d) {
  const out = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)/g;
  let m;
  while ((m = re.exec(String(d ?? "")))) out.push(m[1] ?? Number(m[2]));
  return out;
}

// an arc's points (endpoint parameterization, SVG 1.1 appendix F.6), excluding the start point
function arcPoints([x1, y1], rx, ry, phi, large, sweep, [x2, y2], steps) {
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return [[x2, y2]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const a = (phi * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) { rx *= Math.sqrt(lambda); ry *= Math.sqrt(lambda); }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let k = Math.sqrt(Math.max(0, num / den));
  if (large === sweep) k = -k;
  const cxp = (k * rx * y1p) / ry, cyp = (-k * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angle = (ux, uy, vx, vy) => { const s = ux * vy - uy * vx < 0 ? -1 : 1; return s * Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy))))); };
  const t1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(2, Math.ceil((steps * Math.abs(dt)) / (Math.PI / 2)));
  const pts = [];
  for (let i = 1; i <= n; i++) {
    const t = t1 + (dt * i) / n;
    const x = rx * Math.cos(t), y = ry * Math.sin(t);
    pts.push([cos * x - sin * y + cx, sin * x + cos * y + cy]);
  }
  pts[pts.length - 1] = [x2, y2];
  return pts;
}
const cubic = (p0, p1, p2, p3, steps) => Array.from({ length: steps }, (_, i) => {
  const t = (i + 1) / steps, u = 1 - t;
  return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
});
const quad = (p0, p1, p2, steps) => Array.from({ length: steps }, (_, i) => {
  const t = (i + 1) / steps, u = 1 - t;
  return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
});

// Closed rings of a path (open subpaths are closed: icons are filled shapes).
export function pathRings(d, { steps = 8 } = {}) {
  const tk = tokens(d);
  const rings = [];
  let ring = null, cur = [0, 0], start = [0, 0], cmd = null, lastCtrl = null, lastQuad = null, i = 0;
  const num = () => { const v = tk[i++]; if (typeof v !== "number") throw new Error(`Bad path data near token ${i}`); return v; };
  const close = () => {
    if (ring && ring.length > 2) {
      const [a, b] = [ring[0], ring.at(-1)];
      if (a[0] !== b[0] || a[1] !== b[1]) ring.push([a[0], a[1]]);
      rings.push(ring);
    }
    ring = null;
  };
  const to = (p) => { ring ??= [[cur[0], cur[1]]]; ring.push(p); cur = p; };
  while (i < tk.length) {
    if (typeof tk[i] === "string") cmd = tk[i++];
    else if (!cmd) throw new Error("Path data must start with a command");
    const rel = cmd === cmd.toLowerCase();
    const at = (x, y) => (rel ? [cur[0] + x, cur[1] + y] : [x, y]);
    switch (cmd.toUpperCase()) {
      case "M": { close(); const p = at(num(), num()); cur = p; start = p; ring = [p]; cmd = rel ? "l" : "L"; lastCtrl = lastQuad = null; break; }
      case "L": { to(at(num(), num())); lastCtrl = lastQuad = null; break; }
      case "H": { const x = num(); to([rel ? cur[0] + x : x, cur[1]]); lastCtrl = lastQuad = null; break; }
      case "V": { const y = num(); to([cur[0], rel ? cur[1] + y : y]); lastCtrl = lastQuad = null; break; }
      case "C": { const c1 = at(num(), num()), c2 = at(num(), num()), p = at(num(), num()); for (const q of cubic(cur, c1, c2, p, steps)) to(q); lastCtrl = c2; lastQuad = null; break; }
      case "S": { const c1 = lastCtrl ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : cur; const c2 = at(num(), num()), p = at(num(), num()); for (const q of cubic(cur, c1, c2, p, steps)) to(q); lastCtrl = c2; lastQuad = null; break; }
      case "Q": { const c = at(num(), num()), p = at(num(), num()); for (const q of quad(cur, c, p, steps)) to(q); lastQuad = c; lastCtrl = null; break; }
      case "T": { const c = lastQuad ? [2 * cur[0] - lastQuad[0], 2 * cur[1] - lastQuad[1]] : cur; const p = at(num(), num()); for (const q of quad(cur, c, p, steps)) to(q); lastQuad = c; lastCtrl = null; break; }
      case "A": { const rx = num(), ry = num(), phi = num(), large = num(), sweep = num(); const p = at(num(), num()); for (const q of arcPoints(cur, rx, ry, phi, !!large, !!sweep, p, steps)) to(q); lastCtrl = lastQuad = null; break; }
      case "Z": { cur = start; close(); lastCtrl = lastQuad = null; break; }
      default: throw new Error(`Unknown path command ${cmd}`);
    }
  }
  close();
  return rings;
}

const signedArea = (ring) => ring.reduce((s, [x1, y1], k) => { const [x2, y2] = ring[(k + 1) % ring.length]; return s + (x2 - x1) * (y2 + y1); }, 0);
function inside([x, y], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// SVG rings (y down, in a box × box icon) as CIM rings centred on 0, 0, y up, oriented by depth (clockwise outer rings,
// counter-clockwise holes; the shoelace sum below is positive for clockwise with y up). Coordinates rounded to 3 places.
export function cimRings(rings, { box = 16 } = {}) {
  const flipped = rings.map((r) => r.map(([x, y]) => [+(x - box / 2).toFixed(3), +(box / 2 - y).toFixed(3)]));
  return flipped.map((ring, k) => {
    const probe = ring[0];
    const depth = flipped.filter((other, j) => j !== k && inside(probe, other)).length;
    const clockwise = signedArea(ring) > 0;
    const want = depth % 2 === 0;
    return clockwise === want ? ring : [...ring].reverse();
  });
}
