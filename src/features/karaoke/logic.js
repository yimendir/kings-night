// Karaoke: a queue, one singer on stage, the room scores. The music itself plays on the TV; the app
// only runs the stage. State lives in the shared doc `karaoke`; votes and the mic score are events.
//
// doc: { queue: [{ id, playerId, song }], current: { id, playerId, song, phase, startedAt, voteUntil } | null,
//        history: [{ id, playerId, song, at }] }      phase: 'singing' | 'voting'
// events: k_vote  (ref = performance id, data { stars 1..5, claps })   one per voter
//         k_mic   (ref = performance id, data { score 0..100 })        from the singer's phone
import { api, getParty, serverNow } from '../../lib/store.js'

export const VOTE_MS = 25000
const DOC = 'karaoke'

export function karaokeOf(party) {
  const d = party.docs?.[DOC]?.data
  return { queue: d?.queue || [], current: d?.current || null, history: d?.history || [] }
}

function blank(doc) {
  return { queue: doc?.queue || [], current: doc?.current || null, history: doc?.history || [] }
}

function uid() {
  return Math.random().toString(36).slice(2, 9)
}

/**
 * The show score of one performance, out of 100. Stars from the room carry it (70), applause adds
 * a little (10) and the singer's mic energy adds the rest (20). Without a mic the stars cover that
 * part, so nobody loses points for refusing the microphone prompt.
 */
export function perfScore(perfId, events) {
  let stars = 0
  let voters = 0
  let claps = 0
  let mic = null
  let words = 0
  for (const e of events) {
    if (e.ref !== perfId) continue
    if (e.kind === 'k_vote') {
      const s = Number(e.data?.stars)
      if (s >= 1 && s <= 5) {
        stars += s
        voters += 1
        claps += Math.max(0, Math.min(200, Number(e.data?.claps) || 0))
      }
    } else if (e.kind === 'k_mic') {
      const m = Number(e.data?.score)
      if (m >= 0 && m <= 100) mic = m
      words = Number(e.data?.words) || 0
    }
  }
  const avg = voters ? stars / voters : 0
  const starPts = (avg / 5) * 70
  const clapPts = voters ? Math.min(1, claps / (voters * 12)) * 10 : 0
  const micPts = mic != null ? (mic / 100) * 20 : (avg / 5) * 20
  return { total: voters ? Math.round(starPts + clapPts + micPts) : 0, avg, voters, claps, mic, words }
}

/** Best score per singer, highest first. */
export function leaderboard(history, events) {
  const best = new Map()
  for (const h of history) {
    const s = perfScore(h.id, events)
    if (!s.voters) continue
    const cur = best.get(h.playerId)
    if (!cur || s.total > cur.total) best.set(h.playerId, { playerId: h.playerId, song: h.song, ...s })
  }
  return [...best.values()].sort((a, b) => b.total - a.total)
}

export async function joinQueue(song) {
  const { me } = getParty()
  const clean = song.trim().slice(0, 60)
  if (!me || !clean) return { ok: false }
  return api.putDoc(DOC, (doc) => {
    const d = blank(doc)
    if (d.queue.some((q) => q.playerId === me.id) || d.current?.playerId === me.id) return undefined
    if (d.queue.length >= 30) return undefined
    d.queue.push({ id: uid(), playerId: me.id, song: clean })
    return d
  })
}

export async function leaveQueue(entryId) {
  return api.putDoc(DOC, (doc) => {
    const d = blank(doc)
    if (!d.queue.some((q) => q.id === entryId)) return undefined
    d.queue = d.queue.filter((q) => q.id !== entryId)
    return d
  })
}

/** Put the next person in the queue on stage (only when the stage is empty). */
export async function callNext() {
  return api.putDoc(DOC, (doc) => {
    const d = blank(doc)
    if (d.current || !d.queue.length) return undefined
    const [next, ...rest] = d.queue
    d.queue = rest
    d.current = { ...next, phase: 'singing', startedAt: serverNow() }
    return d
  })
}

/** Song is over: open the vote. */
export async function endSong(perfId) {
  return api.putDoc(DOC, (doc) => {
    const d = blank(doc)
    if (!d.current || d.current.id !== perfId || d.current.phase !== 'singing') return undefined
    d.current = { ...d.current, phase: 'voting', voteUntil: serverNow() + VOTE_MS }
    return d
  })
}

/** Close the vote and clear the stage. Safe to call from several phones: one write wins. */
export async function closeVote(perfId) {
  return api.putDoc(DOC, (doc) => {
    const d = blank(doc)
    if (!d.current || d.current.id !== perfId) return undefined
    const { id, playerId, song } = d.current
    d.history = [...d.history, { id, playerId, song, at: serverNow() }].slice(-60)
    d.current = null
    return d
  })
}

/** Host: drop whoever is on stage without a score. */
export async function skipCurrent(perfId) {
  return api.putDoc(DOC, (doc) => {
    const d = blank(doc)
    if (!d.current || d.current.id !== perfId) return undefined
    d.current = null
    return d
  })
}

export function vote(perfId, stars, claps) {
  const { me } = getParty()
  return api.addEvent({
    kind: 'k_vote',
    ref: perfId,
    data: { stars, claps },
    onceKey: `kv:${perfId}:${me.id}`,
  })
}

export function sendMic(perfId, score, words = 0) {
  return api.addEvent({ kind: 'k_mic', ref: perfId, data: { score, words }, onceKey: `km:${perfId}` })
}

/** YouTube search for the karaoke version of a song: instrumental plus on-screen lyrics. */
export function karaokeLink(song) {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${song} karaoke`)}`
}
