import { canLink } from "./userLogic.js";

// The signed-in user's rights that the UI follows (section 69): canLink (a saved plan linked and unlinked to features,
// admins only; a new plan is linked by whoever adds it, section 101). Unknown until the portal user is read (userMenu.portalUserForMenu, which now carries the role): no rights until
// then. setUser(user) when it arrives; onChange(cb) for the parts that draw on it (the Plans block's menus, the
// workspace's "Linked to" row).
export function createUserAccess() {
  let user = null;
  const listeners = new Set();
  return {
    get canLink() { return canLink(user); },
    setUser(next) { user = next ?? null; for (const cb of listeners) cb(); },
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  };
}
