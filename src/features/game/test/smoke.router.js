// Stand-in for src/lib/router.js in the render smoke test.
let route = 'game'

export function setRoute(next) {
  route = next
}
export function useRoute() {
  return { code: 'TEST', route, rest: [] }
}
export function getRoute() {
  return { code: 'TEST', route, rest: [] }
}
export function navigate() {}
export function partyUrl() {
  return 'http://localhost/#/TEST'
}
