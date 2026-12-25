// Pure helpers for the host panel: everything here takes plain party data and returns plain data.

export const TEAM_LABEL = { guys: 'Guys', chicks: 'Chicks', joker: 'Joker' }

/** How many of the current guests have the page open right now. */
export function onlineCount(players, online) {
  if (!players?.length || !online?.length) return 0
  const set = new Set(online)
  let n = 0
  for (const p of players) if (set.has(p.id)) n += 1
  return n
}

/** "12 kişi · 9 çevrimiçi" */
export function headline(players, online) {
  const total = players?.length || 0
  if (!total) return 'Henüz kimse yok'
  return `${total} kişi · ${onlineCount(players, online)} çevrimiçi`
}

function count(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (Array.isArray(value)) return value.length
  return 0
}

/** The numbers in the "live" row. */
export function liveStats({ players, online, docs, photos, quotes, missions }) {
  let missionsDone = 0
  for (const m of missions || []) if (m.status === 'done') missionsDone += 1
  return {
    guests: players?.length || 0,
    online: onlineCount(players, online),
    draws: count(docs?.game?.data?.drawCount),
    photos: photos?.length || 0,
    quotes: quotes?.length || 0,
    missionsDone,
  }
}

/** Card game summary from the shared game doc. */
export function gameSummary({ docs, gamePlayers, playersById, online }) {
  const game = docs?.game?.data || null
  const turnId = game?.turnPlayerId || null
  const turn = turnId ? playersById?.[turnId] || null : null
  const kings = game && game.kings != null ? count(game.kings) : null
  return {
    exists: !!game,
    playing: game?.status === 'playing',
    turnId,
    turn,
    turnOnline: !!turnId && !!online?.includes(turnId),
    // the turn sits with someone who is no longer at the table: the hosts should pass it on
    turnAway: !!turn && (turn.removed || !turn.in_game),
    seated: gamePlayers?.length || 0,
    draws: count(game?.drawCount),
    kings: kings == null ? null : Math.min(kings, 4),
  }
}

/** "Find your pair" progress for the round that is running. */
export function pairSummary({ docs, missions }) {
  const data = docs?.pairs?.data || null
  const round = Number(data?.round) || 0
  let total = 0
  let found = 0
  let open = 0
  if (round > 0) {
    for (const m of missions || []) {
      if (m.kind !== 'pair' || m.round !== round) continue
      total += 1
      if (m.status === 'done') found += 1
      else if (m.status === 'active') open += 1
    }
  }
  const started = data?.startedAt ? new Date(data.startedAt) : null
  return {
    round,
    total,
    found,
    open,
    startedAt: started && !Number.isNaN(started.getTime()) ? started : null,
  }
}

/** Everyone who ever joined, removed ones included, in seat order. */
export function guestList(playersById) {
  return Object.values(playersById || {}).sort(
    (a, b) => (a.seat ?? 0) - (b.seat ?? 0) || String(a.created_at).localeCompare(String(b.created_at)),
  )
}

/** "22:41" on the phone's clock. Empty string for anything that is not a date. */
export function clock(value) {
  if (!value) return ''
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** A quote's "said by" is free text, but resolve it if a feature stored a player id there. */
export function saidByName(quote, playersById) {
  const raw = quote?.said_by
  if (!raw) return ''
  return playersById?.[raw]?.name || String(raw)
}

/** startPairRound() resolves { ok, round, pairs }: pairs may be a number or a list. */
export function pairResultText(res) {
  if (!res || res.ok === false) return null
  const pairs = count(res.pairs)
  const round = Number(res.round) || 0
  const head = round ? `${round}. eş turu başladı` : 'Eş turu başladı'
  return pairs ? `${head} · ${pairs} eş` : head
}
