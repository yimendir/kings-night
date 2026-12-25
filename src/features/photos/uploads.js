// The upload queue. It lives outside React on purpose: a photo keeps travelling when the guest
// goes back to the home screen, and re-renders of the party cannot disturb it.
//
// An item goes  preparing -> queued -> uploading -> (gone, the server row took its place)
//                                              \-> failed -> queued (retry) ...
// A single fresh photo is "held" for a few seconds so a caption can be added: the tile already
// shows as sending, the request starts when the hold ends (timer, Gönder, a tap anywhere else,
// the next photo, leaving the screen or locking the phone).
import { useSyncExternalStore } from 'react'
import { api, getParty } from '../../lib/store.js'
import { toast } from '../../ui/index.jsx'
import { prepareImage } from './image.js'
import { CAPTION_MAX, friendlyError } from './logic.js'

export const HOLD_MS = 4000
const SEND_TIMEOUT_MS = 90000
const RETRY_PAUSE_MS = 1200
const MAX_BATCH = 12
const KEEP_PREVIEWS = 30

// items: newest first. previews: Map photoId -> { url, key } for photos this phone uploaded, so its
// own pictures are shown from memory instead of being downloaded again.
let snap = { items: [], previews: new Map() }
const listeners = new Set()
let seq = 0
let preparing = false
let sending = false
let holdTimer = null
let screens = 0

function commit(patch) {
  snap = { ...snap, ...patch }
  listeners.forEach((fn) => fn())
}

function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function find(id) {
  return snap.items.find((i) => i.localId === id) || null
}

function patchItem(id, patch) {
  if (!find(id)) return
  commit({ items: snap.items.map((i) => (i.localId === id ? { ...i, ...patch } : i)) })
}

function removeItem(id) {
  if (find(id)) commit({ items: snap.items.filter((i) => i.localId !== id) })
}

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function revokeSoon(url) {
  // after the next paint, so an <img> that still points at it has been re-rendered first
  if (url) window.setTimeout(() => URL.revokeObjectURL(url), 3000)
}

// ---------------------------------------------------------------- reading

/** { items, previews } and a re-render whenever the queue changes. */
export function useUploads() {
  return useSyncExternalStore(subscribe, () => snap)
}

/** For the home tile: how many photos are on their way / stuck. */
export function uploadCounts() {
  let busy = 0
  let failed = 0
  for (const i of snap.items) {
    if (i.status === 'failed') failed += 1
    else busy += 1
  }
  return { busy, failed }
}

// ---------------------------------------------------------------- adding

/** Files straight from an <input type="file">. `askCaption` holds a single photo for a caption. */
export function addFiles(fileList, { askCaption = false } = {}) {
  let files = Array.from(fileList || []).filter(Boolean)
  if (!files.length) return 0
  if (!getParty().me) {
    toast('Önce partiye katıl', { tone: 'error' })
    return 0
  }
  if (files.length > MAX_BATCH) {
    files = files.slice(0, MAX_BATCH)
    toast(`Tek seferde en fazla ${MAX_BATCH} fotoğraf: ilk ${MAX_BATCH} tanesini aldım`, { ms: 4000 })
  }
  releaseHolds()
  const hold = askCaption && files.length === 1
  const fresh = files.map((file) => ({
    localId: `${Date.now().toString(36)}-${(seq += 1)}`,
    file,
    blob: null,
    url: null,
    w: 0,
    h: 0,
    caption: '',
    status: 'preparing',
    hold,
    holdPaused: false,
    holdSeq: 0,
    error: null,
    tries: 0,
  }))
  // The last file picked is uploaded last, so it is the newest: it goes on top.
  commit({ items: [...fresh.slice().reverse(), ...snap.items] })
  if (hold) armHold(fresh[0].localId)
  pump()
  return fresh.length
}

// ---------------------------------------------------------------- caption hold

/** (Re)start the countdown after which a held photo is sent as it is. */
export function armHold(id) {
  const item = find(id)
  if (!item || !item.hold) return
  window.clearTimeout(holdTimer)
  holdTimer = window.setTimeout(() => releaseHold(id), HOLD_MS)
  patchItem(id, { holdPaused: false, holdSeq: item.holdSeq + 1 })
}

/** The guest is typing: wait for them. */
export function pauseHold(id) {
  const item = find(id)
  if (!item || !item.hold) return
  window.clearTimeout(holdTimer)
  holdTimer = null
  if (!item.holdPaused) patchItem(id, { holdPaused: true })
}

export function setCaption(id, text) {
  patchItem(id, { caption: String(text || '').slice(0, CAPTION_MAX) })
}

export function releaseHold(id) {
  const item = find(id)
  if (!item || !item.hold) return
  window.clearTimeout(holdTimer)
  holdTimer = null
  patchItem(id, { hold: false, holdPaused: false })
  pump()
}

export function releaseHolds() {
  snap.items.filter((i) => i.hold).forEach((i) => releaseHold(i.localId))
}

/**
 * Call from the photo screen's mount effect, return value is the cleanup. When the screen is gone
 * nobody can press Gönder, so a held photo is sent with whatever was typed.
 */
export function attachScreen() {
  screens += 1
  return () => {
    screens -= 1
    window.setTimeout(() => {
      if (screens === 0) releaseHolds()
    }, 150)
  }
}

// ---------------------------------------------------------------- the worker

function oldest(test) {
  for (let i = snap.items.length - 1; i >= 0; i -= 1) if (test(snap.items[i])) return snap.items[i]
  return null
}

function pump() {
  pumpPrepare()
  pumpSend()
}

/** Shrinking is local and quick: do it for every new photo right away, so each tile gets its picture. */
async function pumpPrepare() {
  if (preparing) return
  preparing = true
  try {
    const waiting = (i) => i.status === 'preparing'
    for (let job = oldest(waiting); job; job = oldest(waiting)) {
      const id = job.localId
      try {
        await prepare(id)
      } catch {
        removeItem(id) // never spin on a file that keeps throwing
      }
      pumpSend()
    }
  } finally {
    preparing = false
  }
}

/** One upload at a time, in the order the photos were taken. */
async function pumpSend() {
  if (sending) return
  sending = true
  try {
    const ready = (i) => i.status === 'queued' && !i.hold
    for (let job = oldest(ready); job; job = oldest(ready)) {
      const id = job.localId
      try {
        await send(id)
      } catch (err) {
        patchItem(id, { status: 'failed', error: friendlyError(err) })
      }
    }
  } finally {
    sending = false
  }
}

async function prepare(id) {
  const item = find(id)
  if (!item) return
  let out
  try {
    out = await prepareImage(item.file)
  } catch (err) {
    removeItem(id)
    toast(err?.message || 'Bu fotoğraf açılamadı', { tone: 'error', ms: 4500 })
    return
  }
  if (!find(id)) return // thrown away while it was being prepared
  patchItem(id, {
    file: null,
    blob: out.blob,
    w: out.w,
    h: out.h,
    url: URL.createObjectURL(out.blob),
    status: 'queued',
  })
}

async function send(id) {
  const item = find(id)
  if (!item) return
  if (!getParty().me) {
    patchItem(id, { status: 'failed', error: 'Önce partiye katıl' })
    return
  }
  patchItem(id, { status: 'uploading', error: null, tries: item.tries + 1 })

  const caption = item.caption.trim().slice(0, CAPTION_MAX) || undefined
  const request = api.addPhoto(item.blob, { caption, w: item.w, h: item.h })
  let timer
  let timedOut = false
  const slow = new Promise((_, reject) => {
    timer = window.setTimeout(() => {
      timedOut = true
      reject(new Error('Bağlantı çok yavaş'))
    }, SEND_TIMEOUT_MS)
  })

  try {
    const row = await Promise.race([request, slow])
    finish(id, row)
  } catch (err) {
    // After a timeout the request may still land later: see landedLate.
    request.then(
      (row) => landedLate(id, row),
      () => {},
    )
    const current = find(id)
    if (!current) return
    if (!timedOut && current.tries < 2 && window.navigator.onLine !== false) {
      await wait(RETRY_PAUSE_MS) // one quiet second try: phones drop a request now and then
      patchItem(id, { status: 'queued' })
      return
    }
    patchItem(id, { status: 'failed', error: friendlyError(err) })
    toast('Fotoğraf gitmedi. Telefonunda duruyor, Fotoğraf ekranından tekrar dene.', { tone: 'error', ms: 4500 })
  } finally {
    window.clearTimeout(timer)
  }
}

function finish(id, row) {
  const item = find(id)
  const previews = new Map(snap.previews)
  if (item?.url && row?.id != null) previews.set(row.id, { url: item.url, key: `u:${id}` })
  const dropped = []
  while (previews.size > KEEP_PREVIEWS) {
    const oldest = previews.keys().next().value
    dropped.push(previews.get(oldest).url)
    previews.delete(oldest)
  }
  commit({ items: snap.items.filter((i) => i.localId !== id), previews })
  dropped.forEach(revokeSoon)
}

/** A request we had given up on (timeout) arrived after all. */
function landedLate(id, row) {
  if (!row?.id) return
  const item = find(id)
  if (item && item.status === 'failed') {
    finish(id, row)
    return
  }
  // It was sent again or thrown away in the meantime: do not leave a twin in the archive.
  api.deletePhoto(row.id).catch(() => {})
}

// ---------------------------------------------------------------- actions on stuck photos

export function retryUpload(id) {
  const item = find(id)
  if (!item || item.status !== 'failed') return
  patchItem(id, { status: 'queued', error: null, tries: 0 })
  pump()
}

export function retryFailed() {
  snap.items.filter((i) => i.status === 'failed').forEach((i) => retryUpload(i.localId))
}

/** Throw away a photo that has not been sent (failed, or still waiting). */
export function discardUpload(id) {
  const item = find(id)
  if (!item || item.status === 'uploading') return
  if (item.hold) {
    window.clearTimeout(holdTimer)
    holdTimer = null
  }
  removeItem(id)
  revokeSoon(item.url)
}

/** The photo was deleted from the archive: its local copy is no longer needed. */
export function forgetPreview(photoId) {
  const entry = snap.previews.get(photoId)
  if (!entry) return
  const previews = new Map(snap.previews)
  previews.delete(photoId)
  commit({ previews })
  revokeSoon(entry.url)
}

if (typeof window !== 'undefined') {
  // Signal came back: send what was stuck without making anyone find the retry button.
  window.addEventListener('online', retryFailed)
  // The phone is being locked or pocketed: stop waiting for a caption and get the photo moving.
  window.document?.addEventListener?.('visibilitychange', () => {
    if (window.document.hidden) releaseHolds()
  })
}
