// Shared party state + every write the app can make. See CONTRACT.md for the data shapes.
//
// One module-level store per page. It keeps itself fresh three ways:
//   1. after each local write, 2. a broadcast "sync" nudge from other phones, 3. a cheap
//   rev poll every 2.5 s as the safety net (phones drop websockets all the time).
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { supabase, PHOTO_BUCKET } from './supabase.js'

const POLL_MS = 2500
const EVENT_OVERLAP = 60 // re-read a window of recent event ids: ids are handed out before commit

function blank() {
  return {
    status: 'idle', // idle | loading | ready | not_found | error
    error: null,
    code: null,
    party: null,
    players: [],
    docs: {},
    events: [],
    missions: [],
    photos: [],
    quotes: [],
    myId: null,
    hostKey: null,
    isHost: false,
    online: [],
    offset: 0, // serverTime - clientTime, ms
  }
}

let state = blank()
const listeners = new Set()
let channel = null
let channelReady = false
let pollTimer = null
let refreshing = null
let queued = false
let debounce = null
let lastEventId = 0
const signalHandlers = new Map()

function emit() {
  listeners.forEach((fn) => fn())
}
function set(patch) {
  state = { ...state, ...patch }
  emit()
}
function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function uid() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

function ls(key, value) {
  try {
    if (value === undefined) return window.localStorage.getItem(key)
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    /* private mode: fall through */
  }
  return null
}

async function rpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message || String(error))
  return data
}

// ---------------------------------------------------------------- lifecycle

export function initParty(code) {
  if (state.code === code) return
  teardown()
  lastEventId = 0
  state = {
    ...blank(),
    status: 'loading',
    code,
    myId: ls(`kn:player:${code}`),
    hostKey: ls(`kn:host:${code}`),
  }
  emit()
  refresh().then(verifyHost)

  channelReady = false
  channel = supabase.channel(`party:${code}`, { config: { broadcast: { self: false } } })
  channel.on('broadcast', { event: 'sync' }, () => scheduleRefresh())
  channel.on('broadcast', { event: 'signal' }, ({ payload }) => dispatchSignal(payload))
  channel.on('presence', { event: 'sync' }, () => {
    const ids = new Set()
    Object.values(channel.presenceState()).forEach((metas) =>
      metas.forEach((m) => m.player_id && ids.add(m.player_id)),
    )
    set({ online: [...ids] })
  })
  channel.subscribe((status) => {
    channelReady = status === 'SUBSCRIBED'
    if (channelReady) {
      trackPresence()
      scheduleRefresh()
    }
  })

  pollTimer = window.setInterval(poll, POLL_MS)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onVisible)
}

function teardown() {
  if (channel) supabase.removeChannel(channel)
  channel = null
  channelReady = false
  if (pollTimer) window.clearInterval(pollTimer)
  pollTimer = null
  document.removeEventListener('visibilitychange', onVisible)
  window.removeEventListener('online', onVisible)
}

function onVisible() {
  if (!document.hidden) refresh()
}

function trackPresence() {
  if (channel && channelReady && state.myId) {
    channel.track({ player_id: state.myId }).catch(() => {})
  }
}

async function poll() {
  if (document.hidden || !state.code || state.status === 'not_found') return
  try {
    const rev = await rpc('party_rev', { p_code: state.code })
    if (rev != null && rev !== state.party?.rev) refresh()
  } catch {
    /* offline for a moment: the next tick retries */
  }
}

function scheduleRefresh() {
  window.clearTimeout(debounce)
  debounce = window.setTimeout(refresh, 120)
}

/** Re-read the party from the server. Calls made while one is running are folded into one more. */
export function refresh() {
  if (refreshing) {
    queued = true
    return refreshing
  }
  refreshing = doRefresh().finally(() => {
    refreshing = null
    if (queued) {
      queued = false
      refresh()
    }
  })
  return refreshing
}

async function doRefresh() {
  const code = state.code
  if (!code) return
  let data
  try {
    data = await rpc('party_snapshot', {
      p_code: code,
      p_since_event: Math.max(0, lastEventId - EVENT_OVERLAP),
      p_media_rev: state.party?.media_rev ?? 0,
    })
  } catch (err) {
    if (code === state.code && state.status === 'loading') set({ status: 'error', error: err.message })
    return
  }
  if (code !== state.code) return
  if (!data) {
    set({ status: 'not_found' })
    return
  }
  for (const e of data.events) if (e.id > lastEventId) lastEventId = e.id
  // A doc we just wrote can be newer than a snapshot that was already in flight.
  const docs = { ...data.docs }
  for (const [k, local] of Object.entries(state.docs)) {
    if (!docs[k] || docs[k].version < local.version) docs[k] = local
  }
  set({
    status: 'ready',
    error: null,
    party: data.party,
    players: data.players,
    docs,
    events: mergeById(state.events, data.events, (a, b) => a.id - b.id),
    missions: data.missions,
    photos: data.photos ?? state.photos,
    quotes: data.quotes ?? state.quotes,
    offset: new Date(data.now).getTime() - Date.now(),
  })
}

function mergeById(existing, incoming, sort) {
  if (!incoming?.length) return existing
  const map = new Map(existing.map((x) => [x.id, x]))
  let changed = false
  for (const row of incoming) {
    if (!map.has(row.id)) changed = true
    map.set(row.id, row)
  }
  if (!changed && map.size === existing.length) {
    // same ids: still take the fresh rows (a mission may have changed status)
    return [...map.values()].sort(sort)
  }
  return [...map.values()].sort(sort)
}

function nudge() {
  if (channel) {
    Promise.resolve(channel.send({ type: 'broadcast', event: 'sync', payload: {} })).catch(() => {})
  }
  scheduleRefresh()
}

async function verifyHost() {
  if (!state.hostKey || !state.code) return
  try {
    const ok = await rpc('party_host_check', { p_code: state.code, p_key: state.hostKey })
    set({ isHost: !!ok })
  } catch {
    /* keep the previous answer */
  }
}

/** Called when the page is opened with the host link: remembers the key on this phone. */
export async function claimHost(key) {
  if (!state.code || !key) return false
  ls(`kn:host:${state.code}`, key)
  set({ hostKey: key })
  await verifyHost()
  return state.isHost
}

// ---------------------------------------------------------------- signals (ephemeral)

function dispatchSignal(payload) {
  if (!payload?.event) return
  signalHandlers.get(payload.event)?.forEach((fn) => {
    try {
      fn(payload.payload, payload.from)
    } catch (err) {
      console.error(err)
    }
  })
}

/** Listen for a fire-and-forget message from other phones. Returns the unsubscribe function. */
export function onSignal(event, fn) {
  if (!signalHandlers.has(event)) signalHandlers.set(event, new Set())
  signalHandlers.get(event).add(fn)
  return () => signalHandlers.get(event)?.delete(fn)
}

export function useSignal(event, fn) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => onSignal(event, (...args) => ref.current(...args)), [event])
}

// ---------------------------------------------------------------- reading

let derivedFor = null
let derived = null

function derive(s) {
  if (derivedFor === s) return derived
  const playersById = {}
  for (const p of s.players) playersById[p.id] = p
  const players = s.players.filter((p) => !p.removed)
  const me = s.myId ? players.find((p) => p.id === s.myId) || null : null
  derivedFor = s
  derived = {
    status: s.status,
    ready: s.status === 'ready',
    error: s.error,
    code: s.code,
    party: s.party,
    me,
    players, // everyone who joined and was not removed, in join order
    gamePlayers: players.filter((p) => p.in_game), // the ones sitting in the card game
    playersById, // includes removed players, so old events still resolve to a name
    docs: s.docs, // { [key]: { version, data, updated_at } }
    events: s.events, // oldest first
    missions: s.missions,
    photos: s.photos, // newest first
    quotes: s.quotes, // newest first
    // Host mode (opened the host link) or listed by the hosts as an admin.
    isHost: s.isHost || (!!me && (s.party?.settings?.admins || []).includes(me.id)),
    online: s.online, // player ids with the page open right now
  }
  return derived
}

/** The whole party, re-rendering on every change. */
export function useParty() {
  const s = useSyncExternalStore(subscribe, () => state)
  return useMemo(() => derive(s), [s])
}

/** Same object as useParty(), for code outside React (event handlers, timers). */
export function getParty() {
  return derive(state)
}

/** Current time on the server clock, in ms. Use it for countdowns that all phones must agree on. */
export function serverNow() {
  return Date.now() + state.offset
}

// ---------------------------------------------------------------- writing

function requireMe() {
  if (!state.myId) throw new Error('Önce partiye katıl')
  return state.myId
}

export const api = {
  refresh,

  async join({ name, team, emoji }) {
    const row = await rpc('party_join', {
      p_code: state.code,
      p_name: name,
      p_team: team,
      p_emoji: emoji,
    })
    ls(`kn:player:${state.code}`, row.id)
    set({ myId: row.id, players: [...state.players.filter((p) => p.id !== row.id), row] })
    trackPresence()
    nudge()
    return row
  },

  /** "That existing guest is me" (new phone, cleared browser): take over an existing player row. */
  adopt(id) {
    ls(`kn:player:${state.code}`, id)
    set({ myId: id })
    trackPresence()
  },

  /** Forget who this phone is (used by "this isn't me"). */
  leave() {
    ls(`kn:player:${state.code}`, null)
    set({ myId: null })
  },

  /** patch: { name?, team?, emoji?, in_game? } */
  async updatePlayer(id, patch) {
    const row = await rpc('party_player_update', { p_code: state.code, p_id: id, p_patch: patch })
    set({ players: state.players.map((p) => (p.id === row.id ? row : p)) })
    nudge()
    return row
  },

  updateMe(patch) {
    return api.updatePlayer(requireMe(), patch)
  },

  /**
   * Read-modify-write a shared JSON doc safely when several phones write at once.
   * `updater(current)` gets a private copy of the doc (null if it does not exist yet) and
   * returns the new doc, or undefined to give up without writing. It is called again with
   * fresh data when someone else wrote first, so it must not have side effects.
   * Resolves { ok, data, aborted? }.
   */
  async putDoc(key, updater, { retries = 6 } = {}) {
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const cur = state.docs[key]
      const next = updater(cur ? structuredClone(cur.data) : null)
      if (next === undefined) return { ok: false, aborted: true, data: cur?.data ?? null }
      const res = await rpc('party_doc_put', {
        p_code: state.code,
        p_key: key,
        p_expected: cur?.version ?? 0,
        p_data: next,
      })
      if (res.version > 0) {
        const known = state.docs[key]
        if (!known || known.version <= res.version) {
          set({ docs: { ...state.docs, [key]: { version: res.version, data: res.data } } })
        }
      }
      if (res.ok) {
        nudge()
        return { ok: true, data: res.data }
      }
      await new Promise((r) => window.setTimeout(r, 40 + Math.random() * 120))
    }
    return { ok: false, data: state.docs[key]?.data ?? null }
  },

  /**
   * Append to the party log. Each item: { kind, playerId?, ref?, data?, onceKey? }.
   * playerId defaults to me; pass null for an event about nobody.
   * onceKey makes it idempotent: a second event with the same key is silently dropped.
   * Resolves the rows that were really inserted.
   */
  async addEvents(list) {
    const rows = await rpc('party_events_add', {
      p_code: state.code,
      p_events: list.map((e) => ({
        kind: e.kind,
        player_id: e.playerId === undefined ? state.myId : e.playerId,
        ref: e.ref ?? null,
        data: e.data ?? {},
        once_key: e.onceKey ?? null,
      })),
    })
    if (rows.length) {
      set({ events: mergeById(state.events, rows, (a, b) => a.id - b.id) })
      nudge()
    }
    return rows
  },

  async addEvent(event) {
    const rows = await api.addEvents([event])
    return rows[0] || null
  },

  /** Each item: { playerId, kind, round?, title, detail?, data?, status?, points? } */
  async addMissions(list) {
    const rows = await rpc('party_missions_add', {
      p_code: state.code,
      p_missions: list.map((m) => ({
        player_id: m.playerId ?? m.player_id,
        kind: m.kind,
        round: m.round ?? 0,
        title: m.title,
        detail: m.detail ?? null,
        data: m.data ?? {},
        status: m.status ?? 'active',
        points: m.points ?? 0,
      })),
    })
    if (rows.length) {
      set({ missions: mergeById(state.missions, rows, byCreated) })
      nudge()
    }
    return rows
  },

  /** patch: { status?, points?, title?, detail?, data? } (data replaces the whole data object) */
  async updateMission(id, patch) {
    const row = await rpc('party_mission_update', { p_code: state.code, p_id: id, p_patch: patch })
    set({ missions: state.missions.map((m) => (m.id === row.id ? row : m)) })
    nudge()
    return row
  },

  /** Upload an image Blob (already resized) and add it to the archive. */
  async addPhoto(blob, { caption, w, h } = {}) {
    const type = blob.type || 'image/jpeg'
    const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'
    const path = `${state.code}/${uid()}.${ext}`
    const up = await supabase.storage
      .from(PHOTO_BUCKET)
      .upload(path, blob, { contentType: type, cacheControl: '31536000', upsert: false })
    if (up.error) throw new Error(up.error.message)
    const row = await rpc('party_photo_add', {
      p_code: state.code,
      p_player_id: state.myId,
      p_path: path,
      p_w: w ? Math.round(w) : null,
      p_h: h ? Math.round(h) : null,
      p_caption: caption ?? null,
    })
    set({ photos: [row, ...state.photos.filter((p) => p.id !== row.id)] })
    nudge()
    return row
  },

  async deletePhoto(id) {
    await rpc('party_photo_delete', { p_code: state.code, p_id: id })
    set({ photos: state.photos.filter((p) => p.id !== id) })
    nudge()
  },

  async addQuote({ text, saidBy }) {
    const row = await rpc('party_quote_add', {
      p_code: state.code,
      p_player_id: state.myId,
      p_text: text,
      p_said_by: saidBy ?? null,
    })
    set({ quotes: [row, ...state.quotes.filter((q) => q.id !== row.id)] })
    nudge()
    return row
  },

  async deleteQuote(id) {
    await rpc('party_quote_delete', { p_code: state.code, p_id: id })
    set({ quotes: state.quotes.filter((q) => q.id !== id) })
    nudge()
  },

  /** Fire-and-forget message to every other open phone (not stored). */
  signal(event, payload = {}) {
    if (!channel) return
    Promise.resolve(
      channel.send({ type: 'broadcast', event: 'signal', payload: { event, payload, from: state.myId } }),
    ).catch(() => {})
  },

  host: {
    /** patch: { name?, wrapped_open?, settings? } (settings is merged) */
    async update(patch) {
      const row = state.isHost
        ? await rpc('party_host_update', { p_code: state.code, p_key: state.hostKey, p_patch: patch })
        : await rpc('party_admin_update', { p_code: state.code, p_player_id: state.myId, p_patch: patch })
      set({ party: { ...state.party, ...row } })
      nudge()
      return row
    },
    async setRemoved(playerId, removed) {
      if (state.isHost) {
        await rpc('party_host_player', {
          p_code: state.code,
          p_key: state.hostKey,
          p_player_id: playerId,
          p_removed: removed,
        })
      } else {
        await rpc('party_admin_player', {
          p_code: state.code,
          p_admin_id: state.myId,
          p_player_id: playerId,
          p_removed: removed,
        })
      }
      set({ players: state.players.map((p) => (p.id === playerId ? { ...p, removed } : p)) })
      nudge()
    },
  },
}

function byCreated(a, b) {
  return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1
}
