// Pure helpers for the photo archive: no DOM, no store, safe to run in node.

export const MAX_SIDE = 1600
export const CAPTION_MAX = 140

/** "az önce", "5 dk önce", "2 sa önce", "3 gün önce". `at` is an ISO string or ms. */
export function ago(at, now = Date.now()) {
  const t = typeof at === 'number' ? at : Date.parse(at)
  if (!Number.isFinite(t)) return ''
  const sec = Math.max(0, Math.floor((now - t) / 1000))
  if (sec < 60) return 'az önce'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} dk önce`
  const hours = Math.floor(min / 60)
  if (hours < 24) return `${hours} sa önce`
  return `${Math.floor(hours / 24)} gün önce`
}

/** Target pixel size: longest side at most `max`, never upscaled, never 0. */
export function fitWithin(w, h, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) }
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n))
}

function ratioOf(w, h) {
  return w > 0 && h > 0 ? w / h : 1
}

/** Width/height a grid tile reserves. Extreme shapes are cropped so one photo cannot wreck a row. */
export function tileRatio(w, h) {
  return clamp(ratioOf(w, h), 0.75, 1.5)
}

/** The newest photo spans the full width: square at the tallest, so the grid stays in view. */
export function heroRatio(w, h) {
  return clamp(ratioOf(w, h), 1, 1.6)
}

/** { count, people, recent }: recent = ids of the last (up to 5) different people who shot something. */
export function archiveStats(photos) {
  const seen = new Set()
  const recent = []
  for (const p of photos) {
    if (p.player_id == null || seen.has(p.player_id)) continue
    seen.add(p.player_id)
    if (recent.length < 5) recent.push(p.player_id)
  }
  return { count: photos.length, people: seen.size, recent }
}

/**
 * The cells of the grid, newest first: my uploads that are still on their way, then the archive.
 * A photo I just uploaded keeps the key and the local picture of its upload tile (`previews` is a
 * Map photoId -> { url, key }), so the tile does not blink when the server row arrives.
 */
export function buildGrid(photos, uploads, previews) {
  const cells = []
  for (const item of uploads) {
    cells.push({ key: `u:${item.localId}`, item, photo: null, local: item.url, w: item.w, h: item.h })
  }
  for (const photo of photos) {
    const mine = previews?.get(photo.id)
    cells.push({
      key: mine ? mine.key : `p:${photo.id}`,
      item: null,
      photo,
      local: mine ? mine.url : null,
      w: photo.w,
      h: photo.h,
    })
  }
  return cells
}

/** Supabase and fetch errors arrive in English: say the common ones in Turkish. */
export function friendlyError(err) {
  const msg = String(err?.message || err || '')
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return 'Bağlantı yok gibi'
  }
  if (/too_many_photos/.test(msg)) return 'Arşiv doldu, yeni fotoğraf almıyor'
  if (/exceeded|too large|payload/i.test(msg)) return 'Fotoğraf çok büyük'
  return msg || 'Bir şey ters gitti'
}
