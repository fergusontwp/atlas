// Capture metadata, free of DOM and SDK. Scale limits use SDK scale only to determine visibility.
export function ownerNamesVisible(parcel, scale, fields) {
  if (!parcel?.visible || !parcel.labelsVisible) return false;
  const inScale = ({ minScale = 0, maxScale = 0 }) => (!minScale || scale <= minScale) && (!maxScale || scale >= maxScale);
  if (!inScale(parcel)) return false;
  return (parcel.labelingInfo ?? []).some((label) => {
    if (!inScale(label)) return false;
    const expression = label.labelExpressionInfo?.expression ?? label.labelExpression ?? "";
    return fields.some((field) => {
      const escaped = field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`\\$feature\\s*(?:\\.\\s*${escaped}\\b|\\[\\s*["']${escaped}["']\\s*\\])|\\{${escaped}\\}`, "i").test(expression);
    });
  });
}

// `outline` is a layer or a list of layers (the active outline, selection-outline, and the rest of the selection,
// selection-set): all of them are hidden for the capture unless the selection is included, then put back as they were.
export async function withPrintExclusions({ panel, outline, hideMeasurements }, includeSelected, capture) {
  const outlines = (Array.isArray(outline) ? outline : [outline]).filter(Boolean);
  const highlightOff = panel?.highlightOff, visible = outlines.map((layer) => layer.visible);
  let restoreMeasurements;
  try {
    restoreMeasurements = await hideMeasurements?.();
    if (!includeSelected) {
      if (panel) await panel.setHighlightOff(true);
      for (const layer of outlines) layer.visible = false;
    }
    return await capture();
  } finally {
    if (!includeSelected) outlines.forEach((layer, i) => { layer.visible = visible[i]; });
    const results = await Promise.allSettled([
      Promise.resolve().then(() => restoreMeasurements?.()),
      Promise.resolve().then(() => !includeSelected && panel?.setHighlightOff(highlightOff)),
    ]);
    const failure = results.find((result) => result.status === "rejected");
    if (failure) throw failure.reason;
  }
}
