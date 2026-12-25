// A stand-in for src/lib/store.js with the same semantics the game relies on: a compare-and-swap
// doc, an append-only log with onceKey de-duplication, and a local view that is only as fresh as
// the last refresh. One instance per phone; they all share globalThis.__kings (the "server").
const me = new URL(import.meta.url).searchParams.get('phone')
const server = globalThis.__kings
const local = { docs: {}, events: [] }

const pause = () => new Promise((r) => setTimeout(r, Math.random() * 3))

export function serverNow() {
  return server.clock
}

export function getParty() {
  const playersById = Object.fromEntries(server.players.map((p) => [p.id, p]))
  const players = server.players.filter((p) => !p.removed)
  return {
    ready: true,
    me: players.find((p) => p.id === me) || null,
    players,
    gamePlayers: players.filter((p) => p.in_game),
    playersById,
    docs: local.docs,
    events: local.events,
    isHost: false,
  }
}

function mergeEvents(rows) {
  const map = new Map(local.events.map((e) => [e.id, e]))
  for (const r of rows) map.set(r.id, r)
  local.events = [...map.values()].sort((a, b) => a.id - b.id)
}

export const api = {
  async refresh() {
    await pause()
    local.docs = structuredClone(server.docs)
    local.events = server.events.slice()
  },

  async putDoc(key, updater, { retries = 6 } = {}) {
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const cur = local.docs[key]
      const next = updater(cur ? structuredClone(cur.data) : null)
      if (next === undefined) return { ok: false, aborted: true, data: cur?.data ?? null }
      await pause()
      const live = server.docs[key]
      const expected = cur?.version ?? 0
      if ((live?.version ?? 0) === expected) {
        server.docs[key] = { version: expected + 1, data: structuredClone(next) }
        server.writes += 1
        local.docs = { ...local.docs, [key]: structuredClone(server.docs[key]) }
        return { ok: true, data: local.docs[key].data }
      }
      local.docs = { ...local.docs, [key]: structuredClone(live) }
      await pause()
    }
    return { ok: false, data: local.docs[key]?.data ?? null }
  },

  async addEvents(list) {
    await pause()
    if (server.offline.has(me)) throw new Error('offline')
    const rows = []
    for (const e of list) {
      if (e.onceKey && server.events.some((x) => x.once_key === e.onceKey)) continue
      server.clock += 1
      const row = {
        id: (server.nextId += 1),
        kind: e.kind,
        player_id: e.playerId === undefined ? me : e.playerId,
        ref: e.ref ?? null,
        data: e.data ?? {},
        once_key: e.onceKey ?? null,
        created_at: new Date(server.clock).toISOString(),
      }
      server.events.push(row)
      rows.push(row)
    }
    mergeEvents(rows)
    return rows
  },

  async addEvent(e) {
    return (await api.addEvents([e]))[0] || null
  },

  async updatePlayer(id, patch) {
    await pause()
    return Object.assign(server.players.find((p) => p.id === id), patch)
  },

  updateMe(patch) {
    return api.updatePlayer(me, patch)
  },
}
