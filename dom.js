// Tiny element builder: properties are set directly, which is how Calcite components are driven.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k[2].toLowerCase() + k.slice(3), v); // onclick -> click, oncalciteSelectChange -> calciteSelectChange
    else el[k] = v;
  }
  el.append(...present(children));
  return el;
}

// The children worth drawing: nested lists flattened, null, undefined and false left out (the DOM's own append and
// replaceChildren write them as the text "null", "undefined" or "false").
export const present = (children) => children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false);

// replaceChildren without the nothing: `fill(host, maybeHead, ...rows, more ? button : null)` draws only what is there.
export function fill(el, ...children) {
  el.replaceChildren(...present(children));
  return el;
}
