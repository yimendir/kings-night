// Every write the missions feature makes. The rules themselves live in pure.js.
//
// Who writes what:
//   docs.pairs          only through api.putDoc (compare-and-swap), so a round starts once
//   pair_found / _miss  events; pair_found carries a onceKey per guest and round
//   mission rows        updated by their owner's phone. Two exceptions, both idempotent:
//                       a correct guess also marks the partner's pair mission done, and
//                       starting a round expires the previous round's unfinished pair missions
//   tend()              runs on each guest's own phone and repairs whatever a dropped
//                       connection left half done
import { api, getParty, serverNow } from '../../lib/store.js'
import { toast, haptic } from '../../ui/index.jsx'
import {
  ANSWER_MAX, MISS_COOLDOWN_MS, ROUND_MIN_GAP_MS, ROUND_REDEAL_MS,
  autoSatisfied, buildPairRound, findPairMission, foundEvent, missInfo, mySolo, pairPoints, pairRank,
  pairRef, pastPairs, pickSolo, soloWorth, toMs, usedPairWords,
} from './pure.js'

const wait = (ms) => new Promise((r) => window.setTimeout(r, ms))

function currentRound(party = getParty()) {
  return Number(party.docs?.pairs?.data?.round) || 0
}

async function freshen() {
  try {
    await api.refresh()
  } catch {
    /* the store keeps itself fresh anyway */
  }
}

// ---------------------------------------------------------------- pair rounds

let starting = false

/**
 * Deal a new "find your pair" round to everyone at the party.
 * Resolves { ok, round, pairs: [{ word, playerIds }] }. When another phone (or a double tap)
 * already started one it resolves { ok: false, message } without touching anything.
 */
export async function startPairRound() {
  const party = getParty()
  const before = currentRound(party)
  if (starting) return { ok: false, round: before, pairs: [], message: 'Tur zaten başlatılıyor' }
  const playerIds = party.players.map((p) => p.id)
  if (playerIds.length < 2) throw new Error('Eş turu için en az 2 kişi lazım')

  starting = true
  try {
    const avoid = pastPairs(party.missions)
    const seenWords = usedPairWords(party.missions)
    // A round that was dealt a moment ago is a double tap. A round whose words never arrived
    // (the deal failed) may be replaced after a few seconds, once we can tell the two apart.
    const dealt = party.missions.some((m) => m.kind === 'pair' && Number(m.round) === before)
    let plan = null
    // The doc is the lock: only the phone that moves `round` from `before` to `before + 1` deals.
    const res = await api.putDoc('pairs', (doc) => {
      plan = null
      const now = serverNow()
      if ((Number(doc?.round) || 0) !== before) return undefined
      const age = doc?.startedAt ? now - toMs(doc.startedAt) : Infinity
      if (age < (dealt ? ROUND_MIN_GAP_MS : ROUND_REDEAL_MS)) return undefined
      const usedWords = doc?.usedWords?.length ? doc.usedWords : seenWords
      plan = buildPairRound({ playerIds, round: before + 1, usedWords, avoid })
      return { round: plan.round, startedAt: now, usedWords: plan.usedWords }
    })
    if (res.aborted) {
      return { ok: false, round: Number(res.data?.round) || before, pairs: [], message: 'Tur az önce başladı' }
    }
    if (!res.ok || !plan) throw new Error('Tur başlatılamadı, tekrar dene')

    try {
      await api.addMissions(plan.missions)
    } catch (err) {
      // The answer may have been lost on the way back: look before writing a second time.
      await wait(500)
      await freshen()
      const landed = getParty().missions.some((m) => m.kind === 'pair' && Number(m.round) === plan.round)
      if (!landed) {
        try {
          await api.addMissions(plan.missions)
        } catch {
          throw new Error(`Kelimeler dağıtılamadı (${err.message}). Birkaç saniye sonra turu yeniden başlat.`)
        }
      }
    }

    // Last round's unfinished searches end here. Cosmetic for the app (screens only look at the
    // running round), useful for the recap, so a failure is not worth an error.
    const stale = getParty().missions.filter(
      (m) => m.kind === 'pair' && m.status === 'active' && Number(m.round) < plan.round,
    )
    await Promise.allSettled(stale.map((m) => api.updateMission(m.id, { status: 'expired' })))

    return { ok: true, round: plan.round, pairs: plan.groups }
  } finally {
    starting = false
  }
}

let guessing = false
const foundHere = new Set() // rounds in which the "found" tap happened on this phone

/** Did this phone make the correct guess in that round? (Then it needs no "you were found" alert.) */
export function foundOnThisPhone(round) {
  return foundHere.has(round)
}

async function settlePair(playerId, round, fallbackPoints) {
  const party = getParty()
  const mission = findPairMission(party.missions, playerId, round)
  if (!mission || mission.status === 'done') return
  const ev = foundEvent(party.events, playerId, round)
  const points = Number(ev?.data?.points) || fallbackPoints
  await api.updateMission(mission.id, { status: 'done', points })
}

/**
 * "Buldum": I think `targetId` has my word.
 * Resolves one of
 *   { result: 'found', partnerId, points }
 *   { result: 'miss', left, until }          wrong person: one sip, then a cooldown
 *   { result: 'cooldown', until } | { result: 'locked' } | { result: 'busy' }
 */
export async function guessPair(targetId) {
  const party = getParty()
  const me = party.me
  if (!me) throw new Error('Önce partiye katıl')
  const round = currentRound(party)
  const mine = findPairMission(party.missions, me.id, round)
  if (!round || !mine) throw new Error('Bu turda eşin yok')
  if (guessing) return { result: 'busy' }

  const already = foundEvent(party.events, me.id, round)
  if (already || mine.status === 'done') {
    return {
      result: 'found',
      partnerId: already?.data?.partner ?? mine.data?.partnerIds?.[0] ?? null,
      points: Number(already?.data?.points ?? mine.points) || 0,
    }
  }
  if (mine.status !== 'active') throw new Error('Bu tur bitti')
  const miss = missInfo(party.events, me.id, round)
  if (miss.locked) return { result: 'locked' }
  if (miss.until > serverNow()) return { result: 'cooldown', until: miss.until }

  guessing = true
  try {
    const ref = pairRef(round)
    if (!(mine.data?.partnerIds || []).includes(targetId)) {
      const row = await api.addEvent({ kind: 'pair_miss', ref, data: { guessed: targetId, round } })
      const after = missInfo(getParty().events, me.id, round)
      // if the event is not in the local log yet, answer from what we just wrote
      if (after.count <= miss.count) {
        const left = Math.max(0, miss.left - 1)
        return { result: 'miss', left, until: left ? toMs(row?.created_at || serverNow()) + MISS_COOLDOWN_MS : 0 }
      }
      return { result: 'miss', left: after.left, until: after.until }
    }

    // Right person. Both guests get their own event; the onceKey keeps it to one per guest and
    // round even when both phones confirm in the same second (or a third finds a matched trio).
    const points = pairPoints(pairRank(party.missions, party.events, round, mine.data.word))
    foundHere.add(round)
    try {
      await api.addEvents([
        { kind: 'pair_found', playerId: me.id, ref, data: { partner: targetId, round, points }, onceKey: `pair_found:${round}:${me.id}` },
        { kind: 'pair_found', playerId: targetId, ref, data: { partner: me.id, round, points }, onceKey: `pair_found:${round}:${targetId}` },
      ])
    } catch (err) {
      await freshen()
      if (!foundEvent(getParty().events, me.id, round)) {
        foundHere.delete(round)
        throw err
      }
    }
    // The events are the truth for the points (mine may have been dropped for an earlier one).
    if (!foundEvent(getParty().events, me.id, round) || !foundEvent(getParty().events, targetId, round)) {
      await freshen()
    }
    await Promise.allSettled([settlePair(me.id, round, points), settlePair(targetId, round, points)])
    const mineNow = foundEvent(getParty().events, me.id, round)
    return {
      result: 'found',
      partnerId: mineNow?.data?.partner ?? targetId,
      points: Number(mineNow?.data?.points) || points,
    }
  } finally {
    guessing = false
  }
}

// ---------------------------------------------------------------- solo missions

const busy = new Set() // mission ids with a write in flight
const logged = new Set() // mission ids whose mission_done event this phone already sent

async function logDone(mission, points) {
  logged.add(mission.id)
  try {
    await api.addEvent({
      kind: 'mission_done',
      ref: String(mission.id),
      data: { kind: mission.kind, title: mission.title, points, type: mission.data?.type },
      onceKey: `mission_done:${mission.id}`,
    })
  } catch {
    logged.delete(mission.id) // tend() sends it again later
  }
}

/** Finish my solo mission. extra: { answer?: string, withIds?: playerId[] }. Resolves the row. */
export async function completeSolo(missionId, extra = {}) {
  const party = getParty()
  const mission = party.missions.find((m) => m.id === missionId)
  if (!party.me || !mission || mission.player_id !== party.me.id) throw new Error('Görev bulunamadı')
  if (mission.status !== 'active' || busy.has(missionId)) return mission
  busy.add(missionId)
  try {
    const points = soloWorth(mission)
    const data = { ...mission.data }
    const answer = typeof extra.answer === 'string' ? extra.answer.trim().slice(0, ANSWER_MAX) : ''
    if (answer) data.answer = answer
    if (extra.withIds?.length) data.with = extra.withIds
    const row = await api.updateMission(missionId, { status: 'done', points, data })
    logDone(row || mission, points) // not awaited: the points are in, the log line can follow
    return row || mission
  } finally {
    busy.delete(missionId)
  }
}

/** "Değiştir": drop my current solo mission, no penalty. tend() deals the next one. */
export async function skipSolo(missionId) {
  const party = getParty()
  const mission = party.missions.find((m) => m.id === missionId)
  if (!party.me || !mission || mission.player_id !== party.me.id) throw new Error('Görev bulunamadı')
  if (mission.status !== 'active' || busy.has(missionId)) return
  busy.add(missionId)
  try {
    await api.updateMission(missionId, { status: 'skipped' })
  } finally {
    busy.delete(missionId)
  }
  tend()
}

// ---------------------------------------------------------------- housekeeping on my own phone

let tending = false
let again = false
let retry = null
let dealBlockedUntil = 0
const deals = [] // timestamps of recent deals: a safety valve against a dealing loop

function later(ms = 6000) {
  window.clearTimeout(retry)
  retry = window.setTimeout(tend, ms)
}

/**
 * Keep my missions in order. Safe to call as often as you like (every party change does):
 * it only writes when something is actually missing, and never runs twice at once.
 *   1. more than one active solo mission -> keep the oldest
 *   2. an app-verified mission whose proof exists -> done
 *   3. no active solo mission -> deal the next one
 *   4. I was found (event) but my pair mission does not say so yet -> done
 *   5. a done mission without its mission_done event -> send it
 */
export async function tend() {
  if (tending) {
    again = true
    return
  }
  tending = true
  try {
    await tendOnce()
  } catch (err) {
    console.warn('missions: tend', err)
    later()
  } finally {
    tending = false
    if (again) {
      again = false
      tend()
    }
  }
}

async function tendOnce() {
  let party = getParty()
  const me = party.me
  if (!party.ready || !me) return

  // 1. duplicates (two tabs, or a retry that landed twice)
  const active = mySolo(party.missions, me.id).filter((m) => m.status === 'active')
  for (const extra of active.slice(1)) {
    if (busy.has(extra.id)) continue
    busy.add(extra.id)
    try {
      await api.updateMission(extra.id, { status: 'skipped' })
    } finally {
      busy.delete(extra.id)
    }
  }

  // 2. app-verified missions
  let current = active[0] || null
  if (current && current.data?.type === 'auto' && !busy.has(current.id)) {
    if (autoSatisfied(current, { meId: me.id, photos: party.photos, quotes: party.quotes, events: party.events })) {
      const row = await completeSolo(current.id)
      if (row?.status === 'done') {
        haptic([14, 40, 14])
        toast(`Görev tamam · +${row.points} puan`, { tone: 'success' })
        current = null
      }
    }
  }

  // 3. deal
  party = getParty()
  const now = Date.now()
  const stillActive = party.missions.some((m) => m.kind === 'solo' && m.player_id === me.id && m.status === 'active')
  if (!stillActive && now >= dealBlockedUntil) {
    const mine = mySolo(party.missions, me.id)
    const { mission } = pickSolo({ meId: me.id, players: party.players, mine })
    if (mission) {
      while (deals.length && now - deals[0] > 60000) deals.shift()
      if (deals.length >= 12) {
        dealBlockedUntil = now + 30000
        later(30500)
      } else {
        deals.push(now)
        const rows = await api.addMissions([mission])
        const visible = getParty().missions.some((m) => m.kind === 'solo' && m.player_id === me.id && m.status === 'active')
        if (!rows?.length || !visible) {
          // the write did not show up: do not hammer the server, look again in a while
          dealBlockedUntil = Date.now() + 15000
          later(15500)
        }
      }
    }
  } else if (!stillActive) {
    later(Math.max(1000, dealBlockedUntil - now + 500))
  }

  // 4. my partner found me while this phone was busy or asleep
  party = getParty()
  for (const m of party.missions) {
    if (m.kind !== 'pair' || m.player_id !== me.id || m.status === 'done' || busy.has(m.id)) continue
    const ev = foundEvent(party.events, me.id, Number(m.round))
    if (!ev) continue
    // only the oldest row of a round counts (see findPairMission)
    if (findPairMission(party.missions, me.id, Number(m.round))?.id !== m.id) continue
    busy.add(m.id)
    try {
      await api.updateMission(m.id, { status: 'done', points: Number(ev.data?.points) || pairPoints(99) })
    } finally {
      busy.delete(m.id)
    }
  }

  // 5. a finished mission whose event never made it
  const doneRefs = new Set()
  for (const e of party.events) if (e.kind === 'mission_done' && e.player_id === me.id) doneRefs.add(String(e.ref))
  for (const m of party.missions) {
    if (m.kind !== 'solo' || m.player_id !== me.id || m.status !== 'done') continue
    if (doneRefs.has(String(m.id)) || logged.has(m.id)) continue
    await logDone(m, Number(m.points) || 0)
  }
}
