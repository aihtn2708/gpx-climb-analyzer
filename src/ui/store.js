/**
 * Minimal app state with change notifications.
 *   store.set({ ... })          merge + emit 'change' with the changed keys
 *   store.on(key, fn)           fn(value, state) when `key` changes
 */
export function createStore(initial) {
  const state = { ...initial };
  const listeners = new Map();
  return {
    get: () => state,
    set(patch) {
      Object.assign(state, patch);
      for (const key of Object.keys(patch)) (listeners.get(key) || []).forEach(fn => fn(state[key], state));
    },
    on(key, fn) {
      if (!listeners.has(key)) listeners.set(key, []);
      listeners.get(key).push(fn);
    },
  };
}
