import { cleanName } from "./contactLogic.js";

// The header's user button (section 59): pure.

// Initials for the avatar: the first letter of the first and of the last name ("Jo Tester" -> "JT", "Mary Ann Van
// Dyke" -> "MD"), one letter for a single name ("Jo" -> "J"), upper case. Runs of spaces count as one (cleanName). An
// empty name gives "" (the avatar shows a person icon).
export function initialsOf(name) {
  const clean = cleanName(name);
  if (!clean) return "";
  const words = clean.split(" ");
  const first = (w) => Array.from(w)[0] ?? "";
  const letters = words.length === 1 ? first(words[0]) : first(words[0]) + first(words.at(-1));
  return letters.toLocaleUpperCase();
}

// The name to show: the portal full name (one space between names), else the username, else "".
export const displayName = (fullName, username) => cleanName(fullName) || cleanName(username) || "";

// Who may change a saved plan's links to features (section 69): administrators only, the signed-in user's portal role
// "org_admin" (a custom administrator role reports org_admin too, as the staff list's admin check reads it). Anyone else,
// or a user not known yet: no. A UI rule: ArcGIS Online can't limit edits per field.
export const canLink = (user) => String(user?.role ?? "") === "org_admin";


// Whether the workspace may set the plan's links (section 101): on a new plan, anyone (saving it needs the right to add
// to the Plans layer, plansLayer.js); on a saved plan being edited, only with canLink.
export const canLinkInWorkspace = ({ admin = false, editing = false } = {}) => !editing || !!admin;
