/**
 * The storage adapter is injected rather than reached for, which is what lets
 * a Map-backed fake cover the settings under `environment: 'node'` instead of
 * dragging jsdom in to test a few lines of JSON handling.
 */

/** Just the two methods, so a fake is four lines. */
export interface StorageAdapter {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** localStorage where it works, and a black hole where it does not. */
export function browserStorage(): StorageAdapter {
  try {
    const storage = globalThis.localStorage
    if (storage) return storage
  } catch {
    // Accessing the property itself throws when site data is blocked.
  }
  return {
    getItem: () => null,
    setItem: () => {},
  }
}
