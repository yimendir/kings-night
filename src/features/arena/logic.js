// Arena lifecycle, kept in the shared doc `arena`:
// { status: 'lobby' | 'playing' | 'done', lobby: [playerId], gameId, roster: [playerId],
//   startedAt, winner, order: [playerId in elimination order], endedAt }
import { api, getParty, serverNow } from '../../lib/store.js'

const DOC = 'arena'

export function arenaOf(party) {
  const d = party.docs?.[DOC]?.data
  return {
    status: d?.status || 'lobby',
    lobby: d?.lobby || [],
    gameId: d?.gameId || null,
    roster: d?.roster || [],
    winner: d?.winner || null,
    order: d?.order || [],
    endedAt: d?.endedAt || 0,
  }
}

function base(doc) {
  return { status: 'lobby', lobby: [], gameId: null, roster: [], winner: null, order: [], endedAt: 0, ...(doc || {}) }
}

export function joinLobby() {
  const { me } = getParty()
  return api.putDoc(DOC, (doc) => {
    const d = base(doc)
    if (!me || d.lobby.includes(me.id)) return undefined
    d.lobby = [...d.lobby, me.id]
    return d
  })
}

export function leaveLobby() {
  const { me } = getParty()
  return api.putDoc(DOC, (doc) => {
    const d = base(doc)
    if (!me || !d.lobby.includes(me.id)) return undefined
    d.lobby = d.lobby.filter((id) => id !== me.id)
    return d
  })
}

export function startArena() {
  const { players } = getParty()
  const here = new Set(players.map((p) => p.id))
  return api.putDoc(DOC, (doc) => {
    const d = base(doc)
    const roster = d.lobby.filter((id) => here.has(id)).slice(0, 24)
    if (d.status === 'playing' || roster.length < 2) return undefined
    return {
      ...d,
      status: 'playing',
      gameId: Math.random().toString(36).slice(2, 9),
      roster,
      startedAt: serverNow(),
      winner: null,
      order: [],
      endedAt: 0,
    }
  })
}

/** Called by the TV when one player is left. */
export function finishArena(gameId, winner, order) {
  return api.putDoc(DOC, (doc) => {
    const d = base(doc)
    if (d.status !== 'playing' || d.gameId !== gameId) return undefined
    return { ...d, status: 'done', winner, order, endedAt: serverNow() }
  })
}

/** Back to the lobby (everyone who played stays signed up). */
export function resetArena() {
  return api.putDoc(DOC, (doc) => {
    const d = base(doc)
    return { ...d, status: 'lobby', gameId: null, roster: [], winner: null, order: [], endedAt: 0 }
  })
}
