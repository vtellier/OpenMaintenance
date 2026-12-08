// Where the browser keeps small per-device settings: the Equipments list's
// preferences and the last space used. A fake stands in for it in tests.

/** The part of the browser's localStorage that the settings use. */
export interface PrefsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * The browser's localStorage. Reached on each call, not when this module
 * loads, so a browser that refuses access only fails the call, which the
 * functions that use it catch.
 */
export const browserStorage: PrefsStorage = {
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: key => localStorage.removeItem(key),
}
