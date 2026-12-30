// The File this email dialog's state (section 98): the chosen place and the ticks. Pure, tested
// (fileDialogState.test.mjs). A place is { key, kind, label, ... } (the dialog keeps what it needs to file on it); the
// reducer reads only key and from.
//
// state: { place, suggestions: [keys], messages: [bool], attachments: [bool], keep, keepTouched, picking }
//   place: the chosen place, or null (File email stays disabled: "Choose where this email goes.");
//   picking: Pick on the map is on (the dialog is a bar over the map until a feature is picked or it is cancelled);
//   keep: "Keep the original email" (v1): ticked while every message is, unless the user changed it.
// Actions: init, suggestions, choose, clear, startPick, cancelPick, picked, toggleMessage, toggleAttachment, toggleKeep,
// allMessages, noMessages, allAttachments, noAttachments (section 100).
export const initialFileState = () => ({ place: null, suggestions: [], messages: [], attachments: [], keep: true, keepTouched: false, picking: false });

const allTicked = (list) => list.length > 0 && list.every(Boolean);

export function fileDialogState(state = initialFileState(), action = {}) {
  const s = state ?? initialFileState();
  switch (action.type) {
    // a new email: every message and attachment ticked; keep when there is an original
    case "init": {
      const messages = Array.from({ length: action.messages ?? 0 }, () => true);
      return { ...initialFileState(), messages, attachments: Array.from({ length: action.attachments ?? 0 }, () => true), keep: !!action.original && messages.length > 0 };
    }
    // the suggestions found (they arrive after the dialog opens): a chosen suggestion that no longer exists is dropped
    case "suggestions": {
      const keys = (action.places ?? []).map((p) => p.key);
      const gone = s.place?.from === "suggestion" && !keys.includes(s.place.key);
      return { ...s, suggestions: keys, place: gone ? null : s.place };
    }
    case "choose": return action.place ? { ...s, place: action.place, picking: false } : s;
    case "clear": return { ...s, place: null };
    case "startPick": return { ...s, picking: true };
    // Cancel (or Esc) on the map bar: back to the dialog exactly as it was
    case "cancelPick": return { ...s, picking: false };
    // a feature with notes picked on the map: it becomes the place, the ticks unchanged
    case "picked": return action.place ? { ...s, picking: false, place: { ...action.place, from: "pick" } } : s;
    case "toggleMessage": {
      const messages = s.messages.map((v, i) => (i === action.index ? !v : v));
      return { ...s, messages, keep: s.keepTouched ? s.keep : allTicked(messages) };
    }
    case "toggleAttachment": return { ...s, attachments: s.attachments.map((v, i) => (i === action.index ? !v : v)) };
    // section 100: Select all / Select none (Keep follows the messages, as for one tick)
    case "allMessages": case "noMessages": {
      const messages = s.messages.map(() => action.type === "allMessages");
      return { ...s, messages, keep: s.keepTouched ? s.keep : allTicked(messages) };
    }
    case "allAttachments": case "noAttachments": return { ...s, attachments: s.attachments.map(() => action.type === "allAttachments") };
    case "toggleKeep": return { ...s, keep: !s.keep, keepTouched: true };
    default: return s;
  }
}

// What File email needs: a place and at least one message (Move needs only the place). Returns "" or the reason.
export function fileBlocker(s, { move = false, reasons }) {
  if (!s?.place) return reasons.NO_PLACE;
  if (!move && !(s.messages ?? []).some(Boolean)) return reasons.NO_MESSAGE;
  return "";
}

// The ticked indexes of a list of booleans.
export const ticked = (list) => (list ?? []).flatMap((v, i) => (v ? [i] : []));
