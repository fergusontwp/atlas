// Cutting a very large plan image into tiles. Pure geometry: no DOM and no SDK imports, so it can be tested alone.
//
// A tile is { row, col, x, y, w, h } in pixels of the whole image. A grid of cols x rows tiles covers the image exactly:
// no gaps, no overlaps, and tile sizes along an axis differ by at most one pixel.

import { imageCorners, offsetImageTransform } from "./worldFile.js";

// total pixels cut into `parts` spans [{ start, size }] of nearly equal size.
export function splitSpans(total, parts) {
  const spans = [];
  for (let i = 0; i < parts; i++) {
    const start = Math.round((i * total) / parts);
    const end = Math.round(((i + 1) * total) / parts);
    spans.push({ start, size: end - start });
  }
  return spans;
}

export function tileGrid(W, H, cols, rows) {
  const xs = splitSpans(W, cols);
  const ys = splitSpans(H, rows);
  const tiles = [];
  ys.forEach((yy, row) => xs.forEach((xx, col) => tiles.push({ row, col, x: xx.start, y: yy.start, w: xx.size, h: yy.size })));
  return tiles;
}

// Attachment name of a tile: plan_r0c0.png
export const tileName = (tile, ext = "png") => `plan_r${tile.row}c${tile.col}.${ext}`;

// The fewest tiles per axis that keep every tile's sides within maxSide.
export const minGrid = (W, H, maxSide) => ({ cols: Math.ceil(W / maxSide), rows: Math.ceil(H / maxSide) });

// A first guess at the grid for an image whose whole PNG is about estimatedBytes: enough tiles that each should come in
// under tileMaxBytes (with `safety` to spare), at least the side limit's minimum, and as close to square as the
// image's shape allows.
export function gridForBytes(W, H, { estimatedBytes, tileMaxBytes, maxSide, safety = 1.25 }) {
  const min = minGrid(W, H, maxSide);
  const want = Math.max(1, Math.ceil((estimatedBytes * safety) / tileMaxBytes));
  let cols = Math.max(min.cols, Math.round(Math.sqrt((want * W) / H)));
  let rows = Math.max(min.rows, Math.ceil(want / cols));
  while (cols * rows < want) {
    if (W / cols >= H / rows) cols++;
    else rows++;
  }
  return { cols, rows };
}

// One more cut along the longer tile side, for when a tile came out too big. null when the tiles are already as small
// as minSide allows.
export function refineGrid({ cols, rows }, W, H, minSide = 256) {
  const tw = W / cols;
  const th = H / rows;
  if (tw >= th && tw / 2 >= minSide) return { cols: cols + 1, rows };
  if (th / 2 >= minSide) return { cols, rows: rows + 1 };
  if (tw / 2 >= minSide) return { cols: cols + 1, rows };
  return null;
}

// Map-space corners [TL, TR, BR, BL] of a tile, from the image transform of the whole image.
export const tileCorners = (tile, imageTransform) => imageCorners(offsetImageTransform(imageTransform, tile.x, tile.y), tile.w, tile.h);

// ---- a plan piece taller (or longer) than one canvas may be (section 72)
// The fewest bands (and columns, only past maxSide) whose tiles, each with its halo on every side, stay within the
// browser's per-canvas limits { maxPixels, maxSide }: one render and one PNG per tile, so no canvas ever holds the
// whole piece. W x H: the piece's pixels (without halo). Returns { cols, rows }.
export function bandGrid(W, H, { maxPixels, maxSide, halo = 0 }) {
  const cols = Math.max(1, Math.ceil(W / Math.max(1, maxSide - 2 * halo)));
  const tw = Math.ceil(W / cols) + 2 * halo;
  let rows = Math.max(1, Math.ceil(H / Math.max(1, maxSide - 2 * halo)));
  while ((Math.ceil(H / rows) + 2 * halo) * tw > maxPixels && Math.ceil(H / rows) > 1) rows++;
  return { cols, rows };
}

// What to render for each tile of a banded piece: the tile (tileGrid, piece pixels without halo) and the region of the
// rendered image around it, with up to `halo` pixels each way for the line weight (clamped to the image), as
// { tile, x, y, w, h, trim: { left, right, top, bottom } } in pixels of the rendered image. The rendered image is the
// piece with `left` and `right` pixels more on its sides (rendered past its cuts, as a whole piece is); top and bottom
// have none. W x H: the piece; grid: bandGrid's.
export function bandJobs(W, H, grid, { left = 0, right = 0, halo = 0 } = {}) {
  const Wx = W + left + right;
  return tileGrid(W, H, grid.cols, grid.rows).map((tile) => {
    const x0 = tile.x + left, y0 = tile.y;
    const mL = Math.min(halo, x0), mR = Math.min(halo, Wx - (x0 + tile.w));
    const mT = Math.min(halo, y0), mB = Math.min(halo, H - (y0 + tile.h));
    return { tile, x: x0 - mL, y: y0 - mT, w: tile.w + mL + mR, h: tile.h + mT + mB, trim: { left: mL, right: mR, top: mT, bottom: mB } };
  });
}
