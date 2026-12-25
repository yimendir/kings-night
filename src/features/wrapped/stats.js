// Wrapped number crunching. Pure: no store, no React, no CSS, no browser APIs.
//   computeStats(partyData) -> plain stats object
//   buildSlides(stats)      -> the ordered list of slides that have something to show
//
// Other features own the event emitters, so everything here is defensive: missing fields,
// unknown kinds, unknown player ids and odd values are skipped or defaulted, never fatal.

export const UNKNOWN_NAME = 'Biri'

const MONTHS = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
]

const MAX_FEATURED_QUOTES = 8
const MAX_COLLAGE_PHOTOS = 12
const MAX_PER_COLLAGE = 6

// ---------------------------------------------------------------- small helpers

/** Untrusted text -> one clean line of at most `max` characters. */
export function clip(value, max = 80) {
  if (value == null) return ''
  const chars = Array.from(String(value).replace(/\s+/g, ' ').trim())
  if (chars.length <= max) return chars.join('')
  return `${chars.slice(0, Math.max(1, max - 1)).join('').trimEnd()}…`
}

/** 1234 -> "1.234" (Turkish grouping), always an integer. */
export function fmt(n) {
  const v = Math.round(Number(n) || 0)
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** 134000 -> "2 dk 14 sn" */
export function fmtDuration(ms) {
  const total = Math.max(0, Math.round((Number(ms) || 0) / 1000))
  if (total < 60) return `${total} sn`
  const m = Math.floor(total / 60)
  const s = total % 60
  if (m < 60) return s ? `${m} dk ${s} sn` : `${m} dk`
  const h = Math.floor(m / 60)
  return m % 60 ? `${h} sa ${m % 60} dk` : `${h} sa`
}

function list(value) {
  return Array.isArray(value) ? value.filter((x) => x && typeof x === 'object') : []
}

function isId(value) {
  return (typeof value === 'string' && value.length > 0) || (typeof value === 'number' && Number.isFinite(value))
}

function toMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string' || !value) return null
  const t = Date.parse(value)
  return Number.isFinite(t) ? t : null
}

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function bump(map, key, by = 1) {
  map.set(key, (map.get(key) || 0) + by)
}

/** Map(id -> number) -> [{ id, value }] biggest first; ties keep first-seen order. */
function rank(map) {
  return [...map.entries()]
    .filter(([, value]) => value > 0)
    .map(([id, value]) => ({ id, value }))
    .sort((a, b) => b.value - a.value)
}

function pairKey(a, b) {
  return [String(a), String(b)].sort().join('|')
}

function dateLabel(ms) {
  if (ms == null) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

// ---------------------------------------------------------------- awards

// One winner each, handed out in this order. Every title is a compliment or a friendly joke.
const TOP_AWARDS = [
  { key: 'sips', title: 'Şelale', icon: '🌊', reason: (n) => `${fmt(n)} yudumla gecenin zirvesi` },
  { key: 'photos', title: 'Gecenin Paparazzisi', icon: '📸', reason: (n) => `${fmt(n)} fotoğrafla arşivi o doldurdu` },
  { key: 'quotes', title: 'Kulak Misafiri', icon: '👂', reason: (n) => `${fmt(n)} söz yakaladı` },
  { key: 'rules', title: 'Kural Koyucu', icon: '📜', reason: (n) => (n > 1 ? `${fmt(n)} kural yazdı` : 'Gecenin kuralını o yazdı') },
  { key: 'fastest', title: 'Dedektif', icon: '🔎', reason: () => 'Aradığını en hızlı o buldu', shared: true },
  { key: 'points', title: 'Görev Ustası', icon: '🎯', reason: (n) => `${fmt(n)} görev puanı` },
  { key: 'kingscup', title: 'Kupanın Sahibi', icon: '👑', reason: () => "King's Cup onundu" },
  { key: 'targeted', title: 'Mıknatıs', icon: '🧲', reason: (n) => `${fmt(n)} kez seçildi, kartlar onu sevdi` },
  { key: 'picking', title: 'Dağıtım Şefi', icon: '🎁', reason: (n) => `${fmt(n)} kez yudum dağıttı` },
  { key: 'seven', title: 'Zen Ustası', icon: '🧘', reason: () => "Seven is heaven'da hiç acele etmedi" },
  { key: 'quoted', title: 'Gecenin Sesi', icon: '🎤', reason: (n) => (n > 1 ? `${fmt(n)} sözü arşive girdi` : 'Sözü arşive girdi') },
  { key: 'draws', title: 'Kart Ustası', icon: '🃏', reason: (n) => `${fmt(n)} kart çekti` },
  { key: 'qm', title: 'Soru Ustası', icon: '❓', reason: () => 'Question Master koltuğu onundu' },
  { key: 'mates', title: 'Yol Arkadaşı', icon: '🤝', reason: (n) => (n > 1 ? `${fmt(n)} mate ile gezdi` : 'Mate olarak yalnız bırakmadı') },
]

// For guests who did things but did not top a chart: still about their own night.
const OWN_AWARDS = [
  { key: 'points', title: 'Gizli Ajan', icon: '🕵️', reason: (n) => `${fmt(n)} puanlık görev tamamladı` },
  { key: 'missionCount', title: 'Görev Avcısı', icon: '✅', reason: (n) => `${fmt(n)} görevi halletti` },
  { key: 'photos', title: 'Kadraj Ustası', icon: '🖼️', reason: (n) => `${fmt(n)} kare yakaladı` },
  { key: 'quotes', title: 'Gecenin Muhabiri', icon: '📝', reason: (n) => `${fmt(n)} sözü not etti` },
  { key: 'pairs', title: 'İz Sürücü', icon: '🧭', reason: () => 'Aradığı kişiyi buldu' },
  { key: 'rules', title: 'Fikir Makinesi', icon: '💡', reason: (n) => (n > 1 ? `${fmt(n)} kural önerdi` : 'Bir kural bıraktı') },
  { key: 'sips', title: 'Yudum Ortağı', icon: '🥂', reason: (n) => `${fmt(n)} yudumla eşlik etti` },
  { key: 'targeted', title: 'Aranan Yüz', icon: '⭐', reason: (n) => `${fmt(n)} kez seçildi` },
  { key: 'picking', title: 'Stratejist', icon: '♟️', reason: (n) => `${fmt(n)} hamle yaptı` },
  { key: 'mates', title: 'Sadık Mate', icon: '🫱', reason: () => 'Mate olunca sonuna kadar' },
  { key: 'draws', title: 'Masanın Demirbaşı', icon: '🎴', reason: (n) => `${fmt(n)} kartla masadaydı` },
]

// For guests with no numbers at all. None of these may sound like a consolation prize.
const WARM_AWARDS = [
  { title: 'Gecenin Enerjisi', icon: '⚡', reason: 'Ortam onunla açıldı' },
  { title: 'İyi ki Geldi', icon: '🎄', reason: 'Gece onsuz eksik kalırdı' },
  { title: 'Ortamın Neşesi', icon: '😄', reason: 'Kahkaha garantisi' },
  { title: 'Gecenin Sürprizi', icon: '🎉', reason: 'En güzel anların ortağı' },
  { title: 'Yılbaşı Ruhu', icon: '✨', reason: 'Havayı o getirdi' },
  { title: 'Muhabbet Ustası', icon: '💬', reason: 'Onunla sohbet hiç bitmedi' },
  { title: 'Altın Misafir', icon: '🥇', reason: 'Bir sonraki davetin ilk ismi' },
  { title: 'Vazgeçilmez', icon: '💫', reason: 'Kadro onsuz kurulmaz' },
  { title: 'Pozitif Enerji', icon: '🌟', reason: 'Yanına gelen gülümsedi' },
  { title: 'Keyif Uzmanı', icon: '🎶', reason: 'Gecenin tadını çıkardı' },
  { title: 'Gecenin Klasiği', icon: '🎩', reason: 'Her partiye lazım' },
  { title: 'Ortamın Jokeri', icon: '🎭', reason: 'Her masaya uydu' },
]

function buildAwards(players, metrics) {
  const awards = new Map() // player id -> award
  const give = (player, def, value, tier) => {
    awards.set(player.id, {
      playerId: player.id,
      title: def.title,
      icon: def.icon,
      reason: typeof def.reason === 'function' ? def.reason(value) : def.reason,
      tier,
    })
  }
  const valueOf = (key, id) => metrics[key]?.get(id) || 0

  // 1. Chart toppers. If the real number one already holds a title, a close runner-up may take it.
  for (const def of TOP_AWARDS) {
    const ranked = players
      .map((p) => ({ p, value: valueOf(def.key, p.id) }))
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value)
    if (!ranked.length) continue
    const floor = ranked[0].value * 0.6
    const free = ranked.filter((x) => !awards.has(x.p.id) && x.value >= floor)
    if (!free.length) continue
    if (def.shared) free.forEach((x) => give(x.p, def, x.value, 'top'))
    else give(free[0].p, def, free[0].value, 'top')
  }

  // 2. Everyone else with a number: the thing they did most, relative to the room.
  const maxOf = {}
  for (const def of OWN_AWARDS) {
    maxOf[def.key] = Math.max(0, ...players.map((p) => valueOf(def.key, p.id)))
  }
  const used = new Map()
  const rest = players
    .filter((p) => !awards.has(p.id))
    .map((p) => {
      const options = OWN_AWARDS.map((def, order) => {
        const value = valueOf(def.key, p.id)
        return { def, value, order, share: maxOf[def.key] ? value / maxOf[def.key] : 0 }
      })
        .filter((o) => o.value > 0)
        .sort((a, b) => b.share - a.share || a.order - b.order)
      return { p, options, best: options[0]?.share || 0 }
    })
    .filter((x) => x.options.length)
    .sort((a, b) => b.best - a.best)
  for (const { p, options } of rest) {
    // prefer a title nobody else has yet; fall back to the least used one
    const pick = [...options].sort(
      (a, b) => (used.get(a.def.title) || 0) - (used.get(b.def.title) || 0),
    )[0]
    bump(used, pick.def.title)
    give(p, pick.def, pick.value, 'own')
  }

  // 3. No numbers at all: a warm title, never repeated until the pool runs out.
  let warm = 0
  for (const p of players) {
    if (awards.has(p.id)) continue
    give(p, WARM_AWARDS[warm % WARM_AWARDS.length], 0, 'warm')
    warm += 1
  }

  // Keep join order so nobody is "last" for a reason.
  return players.map((p) => awards.get(p.id)).filter(Boolean)
}

// ---------------------------------------------------------------- quotes and photos

function pickQuotes(all) {
  if (all.length <= MAX_FEATURED_QUOTES) return all
  const score = (q) => {
    const len = Array.from(q.text).length
    if (len >= 16 && len <= 120) return 3
    if (len >= 8 && len <= 180) return 2
    return 1
  }
  // One bucket per speaker (or per catcher when nobody is named), best lines first in each.
  const buckets = new Map()
  for (const q of all) {
    const key = q.saidBy ? `s:${q.saidBy.toLocaleLowerCase('tr')}` : `p:${q.playerId}`
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(q)
  }
  const queues = [...buckets.values()].map((b) => [...b].sort((a, b2) => score(b2) - score(a)))
  queues.sort((a, b) => score(b[0]) - score(a[0]))
  const picked = []
  while (picked.length < MAX_FEATURED_QUOTES && queues.some((q) => q.length)) {
    for (const queue of queues) {
      if (picked.length >= MAX_FEATURED_QUOTES) break
      const next = queue.shift()
      if (next) picked.push(next)
    }
  }
  return picked.sort((a, b) => a.order - b.order)
}

/** Evenly spread over the night, oldest first. */
function pickPhotos(all) {
  if (all.length <= MAX_COLLAGE_PHOTOS) return all
  const out = []
  const step = (all.length - 1) / (MAX_COLLAGE_PHOTOS - 1)
  for (let i = 0; i < MAX_COLLAGE_PHOTOS; i += 1) out.push(all[Math.round(i * step)])
  return [...new Set(out)]
}

/** Layouts with a wide first tile (3 and 5 photos) look best with a landscape shot up there. */
function arrangeCollage(photos) {
  if (photos.length !== 3 && photos.length !== 5) return photos
  const wide = photos.findIndex((p) => p.w && p.h && p.w > p.h * 1.15)
  if (wide <= 0) return photos
  const copy = [...photos]
  const [hero] = copy.splice(wide, 1)
  return [hero, ...copy]
}

// ---------------------------------------------------------------- computeStats

export function computeStats(input) {
  const src = input && typeof input === 'object' ? input : {}
  const playersById = src.playersById && typeof src.playersById === 'object' ? src.playersById : {}
  const players = list(src.players).filter((p) => isId(p.id) && !p.removed)
  const events = list(src.events)
  const missions = list(src.missions)
  const photoRows = list(src.photos)
  const quoteRows = list(src.quotes)
  const me = src.me && typeof src.me === 'object' && isId(src.me.id) ? src.me : null
  const party = src.party && typeof src.party === 'object' ? src.party : null
  const docs = src.docs && typeof src.docs === 'object' ? src.docs : {}

  const localById = new Map(players.map((p) => [p.id, p]))
  const personCache = new Map()
  const person = (id) => {
    if (personCache.has(id)) return personCache.get(id)
    const row = (isId(id) && ((Object.prototype.hasOwnProperty.call(playersById, id) && playersById[id]) || localById.get(id))) || null
    const out = {
      id: isId(id) ? id : null,
      name: clip(row?.name, 22) || UNKNOWN_NAME,
      emoji: typeof row?.emoji === 'string' && row.emoji ? row.emoji : '🎄',
      team: typeof row?.team === 'string' ? row.team : null,
      known: !!row,
    }
    personCache.set(id, out)
    return out
  }
  const withPerson = (rows) => rows.map((r) => ({ person: person(r.id), value: r.value }))

  // ---- one pass over the event log
  const sipsBy = new Map()
  const drawsBy = new Map()
  const targetedBy = new Map()
  const pickingBy = new Map()
  const sevenBy = new Map()
  const cupBy = new Map()
  const rulesBy = new Map()
  const qmBy = new Map()
  const matesBy = new Map()
  const drawRefs = new Set()
  let cards = 0
  let sipsTotal = 0
  let firstEventMs = null
  const rules = []
  const ruleSeen = new Set()
  const matePairs = new Map()
  const pairFinds = new Map()

  for (const e of events) {
    const data = e.data && typeof e.data === 'object' ? e.data : {}
    const pid = isId(e.player_id) ? e.player_id : null
    const at = toMs(e.created_at)
    if (at != null && (firstEventMs == null || at < firstEventMs)) firstEventMs = at

    switch (e.kind) {
      case 'draw': {
        if (isId(e.ref)) {
          if (drawRefs.has(e.ref)) break
          drawRefs.add(e.ref)
        }
        cards += 1
        if (pid != null) bump(drawsBy, pid)
        break
      }
      case 'drink': {
        const sips = Math.min(Math.max(num(data.sips), 0), 60)
        if (sips > 0) {
          sipsTotal += sips
          if (pid != null) bump(sipsBy, pid, sips)
        }
        if (pid != null && String(data.why) === '7') bump(sevenBy, pid)
        break
      }
      case 'pick': {
        if (isId(data.target)) bump(targetedBy, data.target)
        if (pid != null) bump(pickingBy, pid)
        break
      }
      case 'kingscup': {
        if (pid != null) bump(cupBy, pid)
        break
      }
      case 'rule': {
        const text = clip(data.text, 140)
        if (!text) break
        const key = `${pid}|${text.toLocaleLowerCase('tr')}`
        if (ruleSeen.has(key)) break
        ruleSeen.add(key)
        rules.push({ text, person: person(pid) })
        if (pid != null) bump(rulesBy, pid)
        break
      }
      case 'qm': {
        if (pid != null) bump(qmBy, pid)
        break
      }
      case 'mate': {
        const other = data.mate
        if (pid == null || !isId(other) || String(other) === String(pid)) break
        const key = pairKey(pid, other)
        const seen = matePairs.get(key)
        if (seen) seen.count += 1
        else {
          matePairs.set(key, { a: pid, b: other, count: 1 })
          bump(matesBy, pid)
          bump(matesBy, other)
        }
        break
      }
      case 'pair_found': {
        const other = data.partner
        if (pid == null || !isId(other) || String(other) === String(pid)) break
        const fromRef = typeof e.ref === 'string' ? Number(e.ref.split(':')[1]) : NaN
        const round = Number.isFinite(Number(data.round)) && data.round != null ? Number(data.round)
          : Number.isFinite(fromRef) ? fromRef : 0
        const key = `${round}:${pairKey(pid, other)}`
        const seen = pairFinds.get(key)
        if (seen) {
          if (at != null && (seen.at == null || at < seen.at)) seen.at = at
        } else {
          pairFinds.set(key, { a: pid, b: other, round, at, order: pairFinds.size })
        }
        break
      }
      default:
        break
    }
  }

  // ---- missions
  const pointsBy = new Map()
  const missionCountBy = new Map()
  const roundStart = new Map()
  const learnedAll = []
  let missionsDone = 0
  for (const m of missions) {
    const created = toMs(m.created_at)
    if (typeof m.kind === 'string' && /pair/i.test(m.kind) && created != null) {
      const r = num(m.round)
      if (!roundStart.has(r) || created < roundStart.get(r)) roundStart.set(r, created)
    }
    if (m.status !== 'done') continue
    missionsDone += 1
    if (isId(m.player_id)) {
      bump(missionCountBy, m.player_id)
      const pts = Math.max(0, num(m.points))
      if (pts > 0) bump(pointsBy, m.player_id, pts)
    }
    const answer = m.data && typeof m.data === 'object' ? m.data.answer : null
    if ((typeof answer === 'string' || typeof answer === 'number') && clip(answer, 160)) {
      learnedAll.push({
        title: clip(m.title, 90),
        answer: clip(answer, 160),
        person: person(m.player_id),
        playerId: m.player_id,
        at: toMs(m.done_at) ?? created ?? 0,
      })
    }
  }
  const missionTop = [...new Set([...pointsBy.keys(), ...missionCountBy.keys()])]
    .map((id) => ({ person: person(id), points: pointsBy.get(id) || 0, count: missionCountBy.get(id) || 0 }))
    .sort((a, b) => b.points - a.points || b.count - a.count)

  // a few answers, different people first
  learnedAll.sort((a, b) => a.at - b.at)
  const learned = []
  const learnedPeople = new Set()
  for (const item of learnedAll) {
    if (learned.length >= 4) break
    if (learnedPeople.has(item.playerId)) continue
    learnedPeople.add(item.playerId)
    learned.push(item)
  }
  for (const item of learnedAll) {
    if (learned.length >= 4) break
    if (!learned.includes(item)) learned.push(item)
  }

  // ---- pairs: how long after the round was dealt did they find each other?
  const pairsDoc = docs.pairs && typeof docs.pairs === 'object' ? docs.pairs.data : null
  if (pairsDoc && typeof pairsDoc === 'object') {
    const r = num(pairsDoc.round)
    const started = toMs(pairsDoc.startedAt)
    if (started != null && !roundStart.has(r)) roundStart.set(r, started)
  }
  const pairsBy = new Map()
  const pairList = [...pairFinds.values()].map((p) => {
    bump(pairsBy, p.a)
    bump(pairsBy, p.b)
    const start = roundStart.get(p.round)
    const elapsed = p.at != null && start != null ? p.at - start : null
    const elapsedMs = elapsed != null && elapsed >= 0 && elapsed < 12 * 3600 * 1000 ? elapsed : null
    return { a: person(p.a), b: person(p.b), round: p.round, at: p.at, order: p.order, elapsedMs, fastest: false }
  })
  let fastest = null
  const timed = pairList.filter((p) => p.elapsedMs != null)
  if (timed.length) {
    fastest = timed.reduce((best, p) => (p.elapsedMs < best.elapsedMs ? p : best))
  } else if (pairList.length) {
    // no clock to compare against: the first pair to find each other gets the credit
    fastest = pairList.reduce((best, p) => {
      if (p.at != null && best.at != null) return p.at < best.at ? p : best
      return p.order < best.order ? p : best
    })
  }
  if (fastest) fastest.fastest = true
  pairList.sort((a, b) => {
    if (a.fastest !== b.fastest) return a.fastest ? -1 : 1
    if (a.elapsedMs != null && b.elapsedMs != null) return a.elapsedMs - b.elapsedMs
    if ((a.elapsedMs != null) !== (b.elapsedMs != null)) return a.elapsedMs != null ? -1 : 1
    return a.order - b.order
  })
  const fastestBy = new Map()
  if (fastest) {
    if (fastest.a.id != null) fastestBy.set(fastest.a.id, 1)
    if (fastest.b.id != null) fastestBy.set(fastest.b.id, 1)
  }

  // ---- quotes (rows arrive newest first; tell them oldest first)
  const photosBy = new Map()
  const quotesBy = new Map()
  const quotedBy = new Map()
  const nameIndex = new Map()
  for (const p of players) {
    const key = clip(p.name, 40).toLocaleLowerCase('tr')
    if (key && !nameIndex.has(key)) nameIndex.set(key, p.id)
  }
  const quoteSeen = new Set()
  const quotesAll = []
  ;[...quoteRows].reverse().forEach((q, order) => {
    const text = clip(q.text, 280)
    if (!text) return
    const saidBy = clip(q.said_by, 40)
    const key = `${text.toLocaleLowerCase('tr')}|${saidBy.toLocaleLowerCase('tr')}`
    if (quoteSeen.has(key)) return
    quoteSeen.add(key)
    if (isId(q.player_id)) bump(quotesBy, q.player_id)
    const speaker = saidBy ? nameIndex.get(saidBy.toLocaleLowerCase('tr')) : null
    if (speaker != null) bump(quotedBy, speaker)
    quotesAll.push({
      id: q.id ?? `q${order}`,
      text,
      saidBy,
      playerId: isId(q.player_id) ? q.player_id : null,
      by: person(q.player_id),
      order,
    })
  })
  const quotesFeatured = pickQuotes(quotesAll)

  // ---- photos
  const photosAll = []
  ;[...photoRows].reverse().forEach((p) => {
    if (typeof p.path !== 'string' || !p.path) return
    if (isId(p.player_id)) bump(photosBy, p.player_id)
    photosAll.push({
      id: p.id ?? p.path,
      path: p.path,
      w: num(p.w) || null,
      h: num(p.h) || null,
      caption: clip(p.caption, 60),
      by: person(p.player_id),
    })
  })
  const photoPicks = pickPhotos(photosAll)
  const collages = []
  if (photoPicks.length > MAX_PER_COLLAGE) {
    const half = Math.ceil(photoPicks.length / 2)
    collages.push(arrangeCollage(photoPicks.slice(0, half)), arrangeCollage(photoPicks.slice(half)))
  } else if (photoPicks.length) {
    collages.push(arrangeCollage(photoPicks))
  }

  // ---- awards + personal
  const metrics = {
    sips: sipsBy,
    photos: photosBy,
    quotes: quotesBy,
    rules: rulesBy,
    fastest: fastestBy,
    points: pointsBy,
    missionCount: missionCountBy,
    kingscup: cupBy,
    targeted: targetedBy,
    picking: pickingBy,
    seven: sevenBy,
    quoted: quotedBy,
    draws: drawsBy,
    qm: qmBy,
    mates: matesBy,
    pairs: pairsBy,
  }
  const awards = buildAwards(players, metrics).map((a) => ({ ...a, person: person(a.playerId) }))

  const mates = [...matePairs.values()].map((m) => ({ a: person(m.a), b: person(m.b), count: m.count }))

  let personal = null
  if (me) {
    const same = (x) => String(x) === String(me.id)
    const others = (rows) => {
      const names = []
      for (const row of rows) {
        const other = same(row.a.id) ? row.b : same(row.b.id) ? row.a : null
        if (other && !names.includes(other.name)) names.push(other.name)
      }
      return names
    }
    const award = awards.find((a) => same(a.playerId)) || null
    personal = {
      person: person(me.id),
      award: award || { title: WARM_AWARDS[1].title, icon: WARM_AWARDS[1].icon, reason: WARM_AWARDS[1].reason, tier: 'warm' },
      sips: Math.round(sipsBy.get(me.id) || 0),
      cards: drawsBy.get(me.id) || 0,
      missions: missionCountBy.get(me.id) || 0,
      points: pointsBy.get(me.id) || 0,
      photos: photosBy.get(me.id) || 0,
      quotes: quotesBy.get(me.id) || 0,
      mates: others(mates),
      partners: others(pairList),
    }
  }

  const totals = {
    people: players.length,
    cards,
    sips: Math.round(sipsTotal),
    photos: photosAll.length,
    quotes: quotesAll.length,
    missions: missionsDone,
    pairs: pairList.length,
    rules: rules.length,
  }

  const targetedTop = rank(targetedBy)[0]
  const pickerTop = rank(pickingBy)[0]

  return {
    party: {
      name: clip(party?.name, 48) || 'Kings Night',
      date: dateLabel(toMs(party?.created_at) ?? firstEventMs),
    },
    totals,
    sips: withPerson(rank(sipsBy)).map((r) => ({ ...r, value: Math.round(r.value) })).filter((r) => r.value > 0),
    targeted: {
      top: targetedTop && targetedTop.value >= 3 ? { person: person(targetedTop.id), value: targetedTop.value } : null,
      picker: pickerTop && pickerTop.value >= 3 ? { person: person(pickerTop.id), value: pickerTop.value } : null,
    },
    kingscup: withPerson(rank(cupBy)),
    seven: withPerson(rank(sevenBy)),
    rules,
    mates,
    missionTop,
    pairs: { list: pairList, fastest },
    learned: learned.map(({ title, answer, person: who }) => ({ title, answer, person: who })),
    quotes: { featured: quotesFeatured, all: quotesAll, total: quotesAll.length },
    photos: { total: photosAll.length, collages },
    awards,
    personal,
  }
}

// ---------------------------------------------------------------- buildSlides

const ROTATION = ['pine', 'berry', 'frost', 'gold', 'night']
const QUOTE_TONES = ['berry', 'night', 'pine', 'frost', 'gold']

/**
 * Decide which slides exist. Every slide: { key, type, tone, auto, ms, sticky, images, ...payload }.
 * `ms` is how long the slide stays before it advances by itself; `auto: false` (the closer) never
 * advances; `sticky` slides (scrolling lists) stop their timer as soon as someone touches them.
 */
export function buildSlides(stats) {
  const s = stats || computeStats({})
  const t = s.totals
  const slides = []
  const add = (type, tone, payload = {}, opts = {}) => {
    slides.push({ key: `${type}-${slides.length}`, type, tone, auto: true, ms: 6000, sticky: false, images: [], ...opts, ...payload })
  }

  // 1. opener
  const headline = [
    { value: t.people, label: 'kişi' },
    { value: t.cards, label: 'kart' },
    { value: t.sips, label: 'yudum' },
  ].filter((x) => x.value > 0)
  add('opener', 'aurora', { name: s.party.name, date: s.party.date, headline })

  // 2. the night in numbers
  const tiles = [
    { value: t.cards, label: 'kart çekildi', icon: '🃏' },
    { value: t.sips, label: 'yudum içildi', icon: '🥂' },
    { value: t.photos, label: 'fotoğraf', icon: '📸' },
    { value: t.quotes, label: 'söz yakalandı', icon: '👂' },
    { value: t.missions, label: 'görev tamam', icon: '🎯' },
    { value: t.pairs, label: 'ikili buluştu', icon: '🔎' },
  ].filter((x) => x.value > 0)
  if (tiles.length >= 2) add('numbers', 'night', { tiles })

  // 3. most sips
  if (s.sips.length) add('sips', 'berry', { top: s.sips.slice(0, 3) })

  // 4. most targeted / most picking
  if (s.targeted.top || s.targeted.picker) {
    add('targeted', 'frost', { top: s.targeted.top, picker: s.targeted.picker })
  }

  // 5. King's Cup
  if (s.kingscup.length) add('kingscup', 'gold', { drinkers: s.kingscup.slice(0, 4) })

  // 6. slowest hand
  if (s.seven.length) add('seven', 'pine', { top: s.seven[0] })

  // 7. rules
  if (s.rules.length) {
    add('rules', 'night', { rules: s.rules.slice(0, 4), more: Math.max(0, s.rules.length - 4) })
  }

  // 8. mates
  if (s.mates.length) {
    add('mates', 'berry', { pairs: s.mates.slice(0, 5), more: Math.max(0, s.mates.length - 5) })
  }

  // 9. mission champion
  if (s.missionTop.length) add('missions', 'gold', { top: s.missionTop.slice(0, 3) })

  // 10. pairs
  if (s.pairs.list.length) {
    add('pairs', 'pine', { pairs: s.pairs.list.slice(0, 5), more: Math.max(0, s.pairs.list.length - 5) })
  }

  // 11. what we learned
  if (s.learned.length) add('learned', 'frost', { items: s.learned.slice(0, 3) })

  // 12. quotes
  s.quotes.featured.forEach((quote, i) => {
    add('quote', QUOTE_TONES[i % QUOTE_TONES.length], {
      quote,
      index: i + 1,
      count: s.quotes.featured.length,
    })
  })
  if (s.quotes.total > s.quotes.featured.length) {
    add('quotes-all', 'night', { quotes: s.quotes.all, total: s.quotes.total }, { ms: 12000, sticky: true })
  }

  // 13. photos
  s.photos.collages.forEach((photos, i) => {
    add('photos', 'ink', {
      photos,
      total: s.photos.total,
      part: i + 1,
      parts: s.photos.collages.length,
      images: photos.map((p) => p.path),
    })
  })

  // 14. awards
  if (s.awards.length) {
    add('awards', 'night', { awards: s.awards, meId: s.personal?.person.id ?? null }, { ms: 12000, sticky: true })
  }

  // 15. personal
  if (s.personal) add('personal', 'aurora', { me: s.personal }, { ms: 9000 })

  // 16. closer
  add('closer', 'pine', { name: s.party.name }, { auto: false })

  // Rhythm: never the same gradient twice in a row (photo slides share their dark backdrop on purpose).
  for (let i = 1; i < slides.length; i += 1) {
    const prev = slides[i - 1].tone
    if (slides[i].tone !== prev || prev === 'ink') continue
    const next = slides[i + 1]?.tone
    slides[i].tone = ROTATION.find((tone) => tone !== prev && tone !== next) || slides[i].tone
  }
  return slides
}
