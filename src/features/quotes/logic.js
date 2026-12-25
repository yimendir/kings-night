// Pure helpers for Duydum: no DOM, no store, safe to run in node.

export const TEXT_MAX = 280
export const NAME_MAX = 40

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

/** What is sent as the quote: trimmed, blank lines squeezed, never longer than the limit. */
export function cleanText(raw) {
  return String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, TEXT_MAX)
    .trim()
}

/** A typed name: one line, single spaces, max 40. Empty string when nothing usable was typed. */
export function cleanName(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
    .trim()
}

/**
 * Who said it, as the display name to store.
 * who: 'none' | 'custom' | a player id.  Unknown ids (player left) count as nobody.
 */
export function resolveSaidBy(who, custom, players) {
  if (who === 'none' || who == null) return undefined
  if (who === 'custom') return cleanName(custom) || undefined
  const player = players.find((p) => p.id === who)
  return player ? cleanName(player.name) || undefined : undefined
}

export function quoteCounts(quotes, meId) {
  let mine = 0
  if (meId != null) for (const q of quotes) if (q.player_id === meId) mine += 1
  return { total: quotes.length, mine }
}

const ACCENTS = ['gold', 'berry', 'pine', 'frost']

/** A steady colour per quote, so the list does not reshuffle its colours when a new one arrives. */
export function accentFor(id) {
  const s = String(id)
  let sum = 0
  for (let i = 0; i < s.length; i += 1) sum = (sum * 31 + s.charCodeAt(i)) >>> 0
  return ACCENTS[sum % ACCENTS.length]
}

export function friendlyError(err) {
  const msg = String(err?.message || err || '')
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return 'bağlantı yok gibi'
  if (/too_many_quotes/.test(msg)) return 'bu gecelik kasa doldu'
  return msg || 'bir şey ters gitti'
}
