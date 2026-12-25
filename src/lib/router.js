import { useSyncExternalStore } from 'react'

// Hash routes look like  #/<partyCode>            (home)
//                        #/<partyCode>/<route>    (game, missions, photos, quotes, wrapped, host, people)
//                        #/<partyCode>/<route>/<rest...>

function parse() {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  return { code: parts[0] || null, route: parts[1] || 'home', rest: parts.slice(2) }
}

let current = parse()
let key = window.location.hash
const listeners = new Set()

window.addEventListener('hashchange', () => {
  if (window.location.hash === key) return
  key = window.location.hash
  current = parse()
  listeners.forEach((fn) => fn())
})

function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** `{ code, route, rest }` for the current hash. Re-renders on navigation. */
export function useRoute() {
  return useSyncExternalStore(subscribe, () => current)
}

export function getRoute() {
  return current
}

/** Go to a route inside the current party: navigate('game'), navigate('home'), navigate('photos/abc'). */
export function navigate(route = 'home', { replace = false } = {}) {
  const code = current.code
  const hash = !route || route === 'home' ? `#/${code}` : `#/${code}/${route}`
  if (replace) {
    window.history.replaceState(null, '', hash)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    window.location.hash = hash
  }
  window.scrollTo(0, 0)
}

/** Full shareable URL of the party (what the QR code encodes). */
export function partyUrl(code = current.code) {
  return `${window.location.origin}${window.location.pathname}#/${code}`
}
