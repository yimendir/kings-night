// "You drink" alerts: a tiny store fed from the event log.
// Only drink events that name me, arrive while the app is open and are fresh become alerts:
// a guest opening the app later must not get a pile of old ones.
import { useSyncExternalStore } from 'react'
import { serverNow } from '../../lib/store.js'
import { haptic, toast } from '../../ui/index.jsx'
import { wasIssuedHere } from './logic.js'
import { drinkLine } from './copy.js'

const FRESH_MS = 90000 // older drinks are history, not news
const SCAN = 200 // how far back in the log a late-committed event can hide
const KEEP = 8
// cards that speak to the whole table or to the drawer: whoever has the game open just watched
// that card happen and does not need a banner on top of it
const SEEN_ON_TABLE = new Set(['A', '3', '5', '6', 'JOKER', 'kingscup'])

let items = []
let seen = null // ids of the events about me already looked at
let owner = null // whose alerts these are (a phone can change hands)
const listeners = new Set()

function emit() {
  listeners.forEach((fn) => fn())
}

function getItems() {
  return items
}

function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Look at the log again. Call whenever the events change. `onGame`: the game screen is open. */
export function scanDrinks(party, { onGame = false } = {}) {
  const { ready, me, events, playersById } = party
  if (!ready || !me) return
  // first look (or a different guest on this phone): everything so far is history
  const first = seen === null || owner !== me.id
  if (first) {
    seen = new Set()
    owner = me.id
    if (items.length) {
      items = []
      emit()
    }
  }
  const now = serverNow()
  const fresh = []
  const from = first ? 0 : Math.max(0, events.length - SCAN)
  for (let i = from; i < events.length; i += 1) {
    const e = events[i]
    const drinkForMe = e.kind === 'drink' && e.player_id === me.id
    const pickedAsMate = e.kind === 'mate' && e.data?.mate === me.id
    if ((!drinkForMe && !pickedAsMate) || seen.has(e.id)) continue
    seen.add(e.id)
    if (first) continue
    if (pickedAsMate) {
      // no drink yet, but I should know whose sips I now share
      const at = Date.parse(e.created_at)
      if (Number.isFinite(at) && now - at > FRESH_MS) continue
      const by = playersById?.[e.player_id]?.name
      toast(`${by || 'Biri'} seni mate seçti. Biriniz içerse diğeri de içer.`, { ms: 5000 })
      continue
    }
    // my own button press on my own card is not news to me (a mate drink always is)
    if (wasIssuedHere(e.once_key) && e.data?.why !== 'mate') continue
    if (onGame && SEEN_ON_TABLE.has(String(e.data?.why))) continue
    const at = Date.parse(e.created_at)
    if (Number.isFinite(at) && now - at > FRESH_MS) continue
    fresh.push({ id: e.id, sips: Number(e.data?.sips) || 1, text: drinkLine(e, playersById) })
  }
  if (fresh.length) {
    items = [...items, ...fresh].slice(-KEEP)
    emit()
    haptic([30, 50, 30])
  }
}

export function clearAlerts() {
  if (!items.length) return
  items = []
  emit()
}

export function useAlerts() {
  return useSyncExternalStore(subscribe, getItems, getItems)
}
