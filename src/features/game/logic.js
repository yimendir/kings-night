// Kings: every write the card game makes. The rules themselves are pure and live in rules.js;
// this file binds them to the shared store.
//
// Pattern for every state change:
//   1. api.putDoc('game', updater): the updater re-checks the transition on the fresh doc and
//      returns undefined when it is no longer valid, so simultaneous taps collapse into one.
//   2. the events that transition implies were put in doc.outbox by the updater; send them.
//      If this phone dies between 1 and 2, sweepOutbox() on any other phone sends them instead
//      (onceKeys make that safe).
import { api, getParty, serverNow } from '../../lib/store.js'
import * as R from './rules.js'

const KEY = 'game'

/** The game doc of a party object (useParty() / getParty()), or null before the first game. */
export function gameOf(party) {
  return party?.docs?.[KEY]?.data || null
}

function allPlayers() {
  return Object.values(getParty().playersById || {})
}

function seatedIds() {
  return R.seatOrder(allPlayers()).map((p) => p.id)
}

function requireMe() {
  const me = getParty().me
  if (!me) throw new Error('Önce partiye katıl')
  return me
}

// onceKeys of events this phone sent itself: the overlay does not alert me about my own button press
const issued = new Set()
export function wasIssuedHere(onceKey) {
  return !!onceKey && issued.has(onceKey)
}

async function send(events) {
  if (!events?.length) return
  for (const e of events) issued.add(e.onceKey)
  await api.addEvents(events)
}

async function sendOutbox(data, outId) {
  const entry = data?.outbox?.find((o) => o.id === outId)
  if (!entry) return
  try {
    await send(entry.events)
  } catch {
    // the doc is already written; the outbox sweep (on this or any other phone) retries the log
  }
}

function failed(res) {
  // not written and not because the move was already made by someone else: tell the user
  if (!res.ok && !res.aborted) throw new Error('Bağlantı yoğun, tekrar dene')
  return { ok: !!res.ok }
}

// ---------------------------------------------------------------- table

let seatTouchedAt = 0

/** "Masadayım" / "Ara verdim" for this phone's guest. */
export function setSeated(inGame) {
  requireMe()
  seatTouchedAt = Date.now()
  return api.updateMe({ in_game: !!inGame })
}

/** Did this phone just change its own seat? (Otherwise someone else took me off the table.) */
export function seatChangedHere() {
  return Date.now() - seatTouchedAt < 5000
}

/**
 * The table says the turn player walked off without telling the app: take them off the table
 * (they sit down again with "Masadayım") and move the turn on.
 */
export async function benchPlayer(playerId) {
  await api.updatePlayer(playerId, { in_game: false })
  return fixTurn()
}

export async function startGame() {
  const me = requireMe()
  const party = getParty()
  if (!party.isHost && !(party.party?.settings?.starters || []).includes(me.id)) {
    throw new Error('Oyunu ev sahipleri başlatacak')
  }
  if (seatedIds().length < 2) throw new Error('Başlamak için masada en az 2 kişi lazım')
  const res = await api.putDoc(KEY, (doc) =>
    R.start(doc, { players: allPlayers(), starterId: me.id, now: serverNow() }),
  )
  return failed(res)
}

/** Contract: fresh shuffled deck, same players. Called by the host panel. */
export async function resetGame() {
  const res = await api.putDoc(KEY, (doc) => R.reset(doc, { players: allPlayers(), now: serverNow() }))
  return failed(res)
}

/** Contract: pass the turn to the next player. With a card open, closes that card first. */
export async function skipTurn() {
  const g = gameOf(getParty())
  if (!g || g.status !== 'playing') throw new Error('Oyun henüz başlamadı')
  if (g.card) return closeCard(g.card.id)
  const expect = g.turnPlayerId
  const expectAt = g.turnAt
  const res = await api.putDoc(KEY, (doc) =>
    R.passTurn(doc, { players: allPlayers(), now: serverNow(), expect, expectAt }),
  )
  return failed(res)
}

/** The turn player left the table or was removed: move on. Safe to call from every phone. */
export async function fixTurn() {
  const res = await api.putDoc(KEY, (doc) =>
    R.passTurn(doc, { players: allPlayers(), now: serverNow(), onlyIfAway: true }),
  )
  return { ok: !!res.ok }
}

// ---------------------------------------------------------------- cards

export async function drawCard() {
  const me = requireMe()
  const res = await api.putDoc(KEY, (doc) =>
    R.draw(doc, { playerId: me.id, seated: seatedIds(), now: serverNow() }),
  )
  if (res.ok && res.data?.card) await sendOutbox(res.data, `d:${res.data.card.id}`)
  return failed(res)
}

async function commit(drawId, choice, force) {
  const res = await api.putDoc(KEY, (doc) =>
    R.resolve(doc, { drawId, choice, players: allPlayers(), now: serverNow(), force }),
  )
  if (res.ok) await sendOutbox(res.data, `r:${drawId}`)
  return failed(res)
}

/** The drawer finishes their card. choice: { target } | { text } | {} */
export function resolveCard(drawId, choice = {}) {
  return commit(drawId, choice, false)
}

/** Anyone closes a card that is stuck (timeout, host, drawer gone) or the drawer passes on it. */
export async function closeCard(drawId) {
  const g = gameOf(getParty())
  const choice = {}
  if (g?.card?.id === drawId && g.card.rank === '7' && !g.card.result) {
    await freshen()
    choice.taps = R.collectTaps(getParty().events, drawId)
  }
  return commit(drawId, choice, true)
}

export async function rerollCard(drawId) {
  const res = await api.putDoc(KEY, (doc) => R.reroll(doc, { drawId }))
  return failed(res)
}

export async function removeRule(ruleId) {
  const res = await api.putDoc(KEY, (doc) => R.removeRule(doc, { ruleId }))
  return failed(res)
}

// ---------------------------------------------------------------- reaction race (7)

/** Make sure a snapshot that started after this call has landed (taps of other phones). */
async function freshen() {
  if (typeof api.refresh !== 'function') return
  try {
    await api.refresh()
    await api.refresh()
  } catch {
    /* work with what we have */
  }
}

export async function tapRace(drawId) {
  const me = requireMe()
  const event = { kind: 'tap', ref: drawId, data: {}, onceKey: `tap:${drawId}:${me.id}` }
  try {
    await api.addEvent(event)
  } catch {
    await api.addEvent(event) // one quick retry: this is a race
  }
}

const finalizing = new Set()

/** The race is over. Any phone may call this; the doc write decides which one counts. */
export async function finalizeRace(drawId) {
  if (finalizing.has(drawId)) return { ok: false }
  finalizing.add(drawId)
  try {
    await freshen()
    const g = gameOf(getParty())
    if (!g?.card || g.card.id !== drawId || g.card.result) return { ok: false }
    const taps = R.collectTaps(getParty().events, drawId)
    const res = await api.putDoc(KEY, (doc) =>
      R.finalizeRace(doc, { drawId, taps, players: allPlayers(), now: serverNow() }),
    )
    if (res.ok) await sendOutbox(res.data, `r:${drawId}`)
    return { ok: !!res.ok }
  } finally {
    finalizing.delete(drawId)
  }
}

// ---------------------------------------------------------------- drinks reported by hand

// Two phones reporting the same slip within a few seconds log it once.
function bucket() {
  return Math.floor(serverNow() / 8000)
}

export async function reportRuleBreak(ruleId, targetId) {
  const me = requireMe()
  const g = gameOf(getParty())
  const rule = g?.rules?.find((r) => r.id === ruleId)
  if (!rule) throw new Error('Bu kural artık yok')
  await send(
    R.reportEvents({
      target: targetId,
      why: 'rule',
      by: me.id,
      ref: rule.id,
      keyBase: `rule:${rule.id}:${targetId}:${bucket()}`,
      mates: g.mates,
      active: new Set(seatedIds()),
      note: rule.text,
    }),
  )
}

export async function reportQmAnswer(targetId) {
  requireMe()
  const g = gameOf(getParty())
  if (!g?.qm) throw new Error('Şu an Question Master yok')
  await send(
    R.reportEvents({
      target: targetId,
      why: 'qm',
      by: g.qm,
      ref: g.qmRef || null,
      keyBase: `qm:${g.qm}:${targetId}:${bucket()}`,
      mates: g.mates,
      active: new Set(seatedIds()),
    }),
  )
}

// ---------------------------------------------------------------- safety net

const attempts = new Map()

/** Re-send events a transition implied but that never reached the log. Safe on every phone. */
export async function sweepOutbox() {
  const party = getParty()
  const g = gameOf(party)
  if (!party.me || !g?.outbox?.length) return
  const have = new Set()
  for (const e of party.events) if (e.once_key) have.add(e.once_key)
  const now = serverNow()
  const missing = []
  for (const entry of g.outbox) {
    if (!Array.isArray(entry?.events) || now - entry.at < 3000) continue
    const miss = entry.events.filter((e) => !have.has(e.onceKey))
    if (!miss.length) continue
    const tries = attempts.get(entry.id) || 0
    if (tries >= 3) continue
    attempts.set(entry.id, tries + 1)
    missing.push(...miss)
  }
  if (missing.length) await api.addEvents(missing)
}

/** Outbox entries that still have events missing from the log (for the sweep timer). */
export function pendingOutbox(g, onceKeys) {
  if (!g?.outbox?.length) return []
  return g.outbox.filter(
    (entry) =>
      Array.isArray(entry?.events) &&
      (attempts.get(entry.id) || 0) < 3 &&
      entry.events.some((e) => !onceKeys.has(e.onceKey)),
  )
}
