// A stand-in for src/lib/store.js with the same write semantics: compare-and-swap docs, once-keyed
// events, local state that only learns about other phones on refresh(). One instance per phone.
const srv = globalThis.__server
const myId = new URL(import.meta.url).searchParams.get('phone')
const clone = (x) => structuredClone(x)
const lag = () => new Promise((r) => setTimeout(r, 1 + Math.random() * 12))
const stamp = () => new Date((srv.clock += 1)).toISOString()

const local = { players: [], docs: {}, events: [], missions: [], photos: [], quotes: [] }

function pull() {
  for (const key of Object.keys(local)) local[key] = clone(srv[key])
}
pull()

function merge(list, rows) {
  const map = new Map(list.map((x) => [x.id, x]))
  for (const row of rows) map.set(row.id, row)
  return [...map.values()]
}

export function getParty() {
  const players = local.players.filter((p) => !p.removed)
  return {
    ready: true,
    me: players.find((p) => p.id === myId) || null,
    players,
    playersById: Object.fromEntries(local.players.map((p) => [p.id, p])),
    docs: local.docs,
    events: local.events,
    missions: local.missions,
    photos: local.photos,
    quotes: local.quotes,
    isHost: false,
  }
}

export function serverNow() {
  return srv.clock
}

export const api = {
  async refresh() {
    await lag()
    pull()
  },

  async putDoc(key, updater, { retries = 6 } = {}) {
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const cur = local.docs[key]
      const next = updater(cur ? clone(cur.data) : null)
      if (next === undefined) return { ok: false, aborted: true, data: cur?.data ?? null }
      await lag()
      const live = srv.docs[key]
      const expected = cur?.version ?? 0
      let res
      if ((live?.version ?? 0) === expected) {
        srv.docs[key] = { version: expected + 1, data: clone(next) }
        res = { ok: true, version: expected + 1, data: clone(next) }
      } else {
        res = { ok: false, version: live.version, data: clone(live.data) }
      }
      local.docs = { ...local.docs, [key]: { version: res.version, data: res.data } }
      if (res.ok) return { ok: true, data: res.data }
    }
    return { ok: false, data: local.docs[key]?.data ?? null }
  },

  async addEvents(list) {
    await lag()
    if (srv.failEvents) throw new Error('offline')
    const rows = []
    for (const e of list) {
      if (e.onceKey && srv.events.some((x) => x.once_key === e.onceKey)) continue
      const row = {
        id: (srv.seq += 1),
        kind: e.kind,
        player_id: e.playerId === undefined ? myId : e.playerId,
        ref: e.ref ?? null,
        data: clone(e.data ?? {}),
        once_key: e.onceKey ?? null,
        created_at: stamp(),
      }
      srv.events.push(row)
      rows.push(clone(row))
    }
    local.events = merge(local.events, rows).sort((a, b) => a.id - b.id)
    return rows
  },

  async addEvent(event) {
    return (await api.addEvents([event]))[0] || null
  },

  async addMissions(list) {
    await lag()
    if (srv.failMissions) {
      srv.failMissions -= 1
      throw new Error('offline')
    }
    const lost = srv.loseMissionsAnswer
    srv.loseMissionsAnswer = false
    const rows = list.map((m) => ({
      id: `m${(srv.seq += 1)}`,
      player_id: m.playerId,
      kind: m.kind,
      round: m.round ?? 0,
      title: m.title,
      detail: m.detail ?? null,
      data: clone(m.data ?? {}),
      status: m.status ?? 'active',
      points: m.points ?? 0,
      created_at: stamp(),
      done_at: null,
    }))
    srv.missions.push(...rows)
    if (lost) throw new Error('timeout') // written on the server, but the phone never heard back
    local.missions = merge(local.missions, clone(rows))
    return clone(rows)
  },

  async updateMission(id, patch) {
    await lag()
    const row = srv.missions.find((m) => m.id === id)
    if (!row) throw new Error('not found')
    Object.assign(row, clone(patch))
    if (patch.status === 'done' && !row.done_at) row.done_at = stamp()
    local.missions = local.missions.map((m) => (m.id === id ? clone(row) : m))
    return clone(row)
  },
}
