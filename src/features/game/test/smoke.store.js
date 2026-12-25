// Stand-in for src/lib/store.js in the render smoke test: whatever party the test sets.
let party = null

export function setParty(next) {
  party = next
}
export function useParty() {
  return party
}
export function getParty() {
  return party
}
export function serverNow() {
  return globalThis.__now
}
export function useSignal() {}
export function onSignal() {
  return () => {}
}
const noop = async () => ({ ok: true })
export const api = {
  refresh: noop,
  putDoc: noop,
  addEvent: noop,
  addEvents: async () => [],
  updateMe: noop,
  updatePlayer: noop,
  signal() {},
}
