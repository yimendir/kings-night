// Everything about secret missions that needs no network and no DOM: the word list, the solo
// mission pool, the pairing algorithm, point rules and the "what do I show" derivations.
// No imports on purpose, so `node pure.test.mjs` can exercise it directly.

// ---------------------------------------------------------------- rules

/** Points for the 1st, 2nd, 3rd pair to find each other in a round; everyone after gets REST. */
export const PAIR_POINTS = [40, 30, 20]
export const PAIR_POINTS_REST = 20
/** Wrong guesses allowed per round, and the wait after each one. */
export const MAX_MISSES = 3
export const MISS_COOLDOWN_MS = 90 * 1000
/** A second "start round" this soon after the last one is treated as a double tap. */
export const ROUND_MIN_GAP_MS = 8 * 1000
/** ...unless that round's words never arrived (the deal failed): then a short wait is enough. */
export const ROUND_REDEAL_MS = 3 * 1000
/** While a round is this fresh and my word is not here yet, say "dealing" instead of "you missed it". */
export const DEALING_GRACE_MS = 10 * 1000
export const ANSWER_MAX = 80

export function pairPoints(rank) {
  return PAIR_POINTS[rank] ?? PAIR_POINTS_REST
}

export function pairRef(round) {
  return `pair:${round}`
}

// ---------------------------------------------------------------- words

/** Concrete things that are fun to describe without naming. No two are close enough to mix up. */
export const PAIR_WORDS = [
  'kızak', 'tarçın', 'şömine', 'kestane', 'pusula', 'uçurtma', 'fener', 'atkı',
  'eldiven', 'salıncak', 'dürbün', 'mandalina', 'semaver', 'kardan adam', 'lokum', 'nar',
  'çadır', 'bavul', 'şemsiye', 'akordeon', 'davul', 'kaktüs', 'penguen', 'flamingo',
  'ahtapot', 'kirpi', 'baykuş', 'papağan', 'sincap', 'kaplumbağa', 'yunus', 'zürafa',
  'balon', 'konfeti', 'havai fişek', 'mum', 'plak', 'daktilo', 'teleskop', 'mıknatıs',
  'bumerang', 'topaç', 'kum saati', 'dondurma', 'simit', 'baklava', 'turşu', 'zencefil',
  'bal', 'fındık', 'incir', 'kar küresi', 'bere', 'battaniye', 'termos', 'salep',
  'tramvay', 'vapur', 'paraşüt', 'şelale', 'volkan', 'iglo', 'gökkuşağı', 'denizatı',
  'ateşböceği', 'piyano', 'çan', 'anahtar', 'harita', 'mürekkep', 'kaykay', 'trambolin',
  'hamak', 'dönme dolap', 'pamuk şeker', 'ren geyiği', 'kozalak', 'kurabiye', 'sıcak çikolata',
  'patlamış mısır', 'buz pateni', 'tavla', 'zar', 'kumbara', 'pelerin', 'taç',
]

// ---------------------------------------------------------------- solo mission pool
//
// type:  learn = find something out about {name}     (always asks for the short answer)
//        do    = a small social action
//        auto  = the app sees it happen (photo / quote / card draw newer than the mission)
// ask:   answer | who | many | undefined (one tap)   what the "done" sheet collects
// min:   other guests that must be at the party before this one is dealt (default 1, auto 0)
// start: gentle enough to be somebody's very first mission
//
// Content rules: a reason to go and talk to someone, never a dare. Nothing about partners,
// flirting or bodies, nothing that makes anyone perform. Titles stay under 90 characters.

const L = (id, title, points, extra) => ({ id, type: 'learn', title, points, ask: 'answer', ...extra })
const D = (id, title, points, extra) => ({ id, type: 'do', title, points, ...extra })
const A = (id, title, points, auto, extra) => ({ id, type: 'auto', title, points, auto, min: 0, ...extra })

export const SOLO_POOL = [
  L('l01', '{name} en son hangi şehre gitmiş, öğren.', 15),
  L('l02', '{name} bu aralar ne izliyor, öğren.', 15),
  L('l03', '{name} ev sahiplerini nereden tanıyor, öğren.', 10, { start: true }),
  L('l04', '{name} çocukken ne olmak istiyormuş, öğren.', 15),
  L('l05', '{name} en son hangi konsere gitmiş, öğren.', 15),
  L('l06', '{name} en iyi hangi yemeği yapıyor, öğren.', 15),
  L('l07', '{name} hangi şehirde büyümüş, öğren.', 10, { start: true }),
  L('l08', '{name} en son hangi kitabı okumuş, öğren.', 15),
  L('l09', '{name} karaokede hangi şarkıyı seçerdi, öğren.', 15),
  L('l10', '{name} sabahçı mı gece kuşu mu, öğren.', 10),
  L('l11', '{name} kışın en çok ne içmeyi sever, öğren.', 10),
  L('l12', '{name} en son hangi filmi izlemiş, öğren.', 15),
  L('l13', '{name} kaç dil konuşuyor, hangileri, öğren.', 15),
  L('l14', '{name} ananaslı pizzaya ne diyor, öğren.', 10),
  L('l15', '{name} yılbaşı gecesi ne yapacak, öğren.', 15),
  L('l16', '{name} en çok hangi tatlıyı sever, öğren.', 10),
  L('l17', '{name} çay mı içer kahve mi, nasıl içer, öğren.', 10),
  L('l18', '{name} bir yıl başka bir ülkede yaşasa neresini seçerdi, öğren.', 20),
  L('l19', '{name} hangi takımı tutuyor, öğren.', 10),
  L('l20', '{name} en güzel manzarayı nerede görmüş, öğren.', 20),
  L('l21', '{name} hiç evcil hayvan beslemiş mi, adı neymiş, öğren.', 15),
  L('l22', '{name} bu aralar en çok hangi şarkıyı dinliyor, öğren.', 15),
  L('l23', '{name} tatilde denizci mi dağcı mı, öğren.', 10),
  L('l24', '{name} hangi yemeğe asla hayır diyemez, öğren.', 10),

  D('d01', 'Üç farklı kişiyle kadeh tokuştur.', 15, { ask: 'many', askLabel: 'Kimlerle?', min: 3, start: true }),
  D('d02', 'Bu gece ilk kez tanıştığın biriyle aynı fotoğrafa gir.', 20, { ask: 'who', askLabel: 'Kiminle?' }),
  D('d03', 'Daha önce hiç konuşmadığın biriyle iki dakika sohbet et.', 20, { ask: 'who', askLabel: 'Kiminle?' }),
  D('d04', 'Birinin bardağını tazele.', 10, { ask: 'who', askLabel: 'Kimin?', start: true }),
  D('d05', 'Ev sahiplerinden birine parti için teşekkür et.', 10, { start: true }),
  D('d06', 'Müziğe kim bakıyorsa ona bir şarkı öner.', 15, { ask: 'answer', askLabel: 'Hangi şarkı?' }),
  D('d07', 'İki kişiyi birbiriyle tanıştır.', 25, { ask: 'many', askLabel: 'Kimleri?', min: 2 }),
  D('d08', 'Birinden film ya da dizi önerisi al.', 15, { ask: 'answer', askLabel: 'Ne önerdi?' }),
  D('d09', 'Seninle aynı ayda doğan birini bul.', 25, { ask: 'who', askLabel: 'Kim çıktı?', detail: 'Çıkmazsa değiştir, ceza yok.', min: 4 }),
  D('d10', 'Seninle aynı takımı tutan birini bul.', 20, { ask: 'who', askLabel: 'Kim çıktı?', detail: 'Çıkmazsa değiştir, ceza yok.', min: 4 }),
  D('d11', 'Birine atıştırmalık bir şey ikram et.', 10, { ask: 'who', askLabel: 'Kime?' }),
  D('d12', 'En az dört kişilik bir fotoğraf çekilsin, sen de içinde ol.', 25, { ask: 'many', askLabel: 'Kimler vardı?', min: 3 }),
  D('d13', 'Birinden bu şehirde sevdiği bir mekânı öğren.', 15, { ask: 'answer', askLabel: 'Neresi?' }),
  D('d14', 'Bu gece ilk kez tanıştığın üç kişiyle selamlaş.', 20, { ask: 'many', askLabel: 'Kimlerle?', min: 3 }),
  D('d15', 'Üç boş bardağı mutfağa taşı. Ev sahipleri seni sevecek.', 10),
  D('d16', 'Birine bir bardak su götür.', 10, { ask: 'who', askLabel: 'Kime?' }),
  D('d17', 'Biriyle ortak bir tanıdığınızı bulun. Ev sahipleri sayılmaz.', 25, { ask: 'who', askLabel: 'Kiminle?', min: 2 }),
  D('d18', 'Biriyle ikinizin de sevdiği bir şarkı bulun.', 20, { ask: 'answer', askLabel: 'Hangi şarkı?' }),
  D('d19', 'Biriyle ikinizin de gittiği bir şehir bulun.', 20, { ask: 'answer', askLabel: 'Hangi şehir?' }),
  D('d20', 'Bu gecenin şarkısı ne olmalı? Üç kişiye sor.', 20, { ask: 'answer', askLabel: 'En çok hangisi çıktı?', min: 3 }),
  D('d21', 'Buraya en uzaktan gelen kişiyi bul.', 25, { ask: 'who', askLabel: 'Kimmiş?', min: 4 }),
  D('d22', 'Birine en sevdiğin kış yemeğini anlat, onunkini öğren.', 15, { ask: 'answer', askLabel: 'Onunki neymiş?' }),
  D('d23', 'Masadaki en iyi atıştırmalığı seç, birine tavsiye et.', 10, { ask: 'who', askLabel: 'Kime?' }),
  D('d24', 'Birine telefonundaki en güzel manzara fotoğrafını göster.', 15, { ask: 'who', askLabel: 'Kime?' }),
  D('d25', 'İki kişiye yeni yıldan tek kelimelik beklentisini sor.', 20, { ask: 'answer', askLabel: 'Ne dediler?', min: 2 }),

  A('a01', 'Arşive bir fotoğraf ekle.', 15, 'photo', { start: true }),
  A('a02', 'Masadaki en güzel şeyi çek, arşive ekle.', 15, 'photo'),
  A('a03', 'Bir kadeh tokuşturma anını yakala, arşive ekle.', 20, 'photo'),
  A('a04', 'Duyduğun bir cümleyi yaz.', 15, 'quote'),
  A('a05', "Bu gece duyduğun en iyi lafı Overheard'a ekle.", 15, 'quote'),
  A('a06', "Kings'te bir kart çek.", 10, 'draw'),
]

const SOLO_BY_ID = new Map(SOLO_POOL.map((t) => [t.id, t]))

/** The pool entry a solo mission row was dealt from (null for rows this build does not know). */
export function soloDef(mission) {
  return SOLO_BY_ID.get(mission?.data?.poolId) || null
}

/** Points a solo mission pays when it is done. The row itself stays at 0 until then. */
export function soloWorth(mission) {
  const n = Number(mission?.data?.worth)
  return Number.isFinite(n) && n > 0 ? n : soloDef(mission)?.points || 10
}

export const TYPE_LABEL = { learn: 'Öğren', do: 'Yap', auto: 'Otomatik' }

// ---------------------------------------------------------------- small helpers

export function shuffle(list, rng = Math.random) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function pairKey(a, b) {
  return String(a) < String(b) ? `${a}|${b}` : `${b}|${a}`
}

function ms(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  const t = Date.parse(value)
  return Number.isFinite(t) ? t : 0
}

export function toMs(value) {
  return ms(value)
}

function byCreated(a, b) {
  return ms(a.created_at) - ms(b.created_at) || (String(a.id) < String(b.id) ? -1 : 1)
}

// ---------------------------------------------------------------- pairing

function repeats(groups, avoid) {
  let n = 0
  for (const g of groups) {
    for (let i = 0; i < g.length; i += 1) {
      for (let j = i + 1; j < g.length; j += 1) if (avoid.has(pairKey(g[i], g[j]))) n += 1
    }
  }
  return n
}

/**
 * Split ids into pairs; with an odd count the last group is a trio. Fewer than two ids: no groups.
 * `avoid` is a Set of pairKey()s from earlier rounds: the shuffle with the fewest repeats wins,
 * so people keep meeting someone new for as long as that is possible.
 */
export function makeGroups(ids, { avoid, rng = Math.random, tries = 80 } = {}) {
  const list = [...new Set(ids)]
  if (list.length < 2) return []
  let best = null
  let bestScore = Infinity
  for (let t = 0; t < tries; t += 1) {
    const s = shuffle(list, rng)
    const groups = []
    for (let i = 0; i + 1 < s.length; i += 2) groups.push([s[i], s[i + 1]])
    if (s.length % 2) groups[groups.length - 1].push(s[s.length - 1])
    const score = avoid?.size ? repeats(groups, avoid) : 0
    if (score < bestScore) {
      best = groups
      bestScore = score
    }
    if (bestScore === 0) break
  }
  return best
}

/** `count` different words, unused ones first. Only when the list has run out does it start over. */
export function pickWords(count, used = [], rng = Math.random) {
  const usedSet = new Set(used)
  const fresh = shuffle(PAIR_WORDS.filter((w) => !usedSet.has(w)), rng)
  if (fresh.length >= count) return fresh.slice(0, count)
  const again = shuffle(PAIR_WORDS.filter((w) => !fresh.includes(w)), rng)
  return [...fresh, ...again].slice(0, count)
}

/** Pairs that already happened, as a Set of pairKey()s, read from every pair mission so far. */
export function pastPairs(missions) {
  const set = new Set()
  for (const m of missions || []) {
    if (m?.kind !== 'pair') continue
    for (const other of m.data?.partnerIds || []) set.add(pairKey(m.player_id, other))
  }
  return set
}

export function usedPairWords(missions) {
  const out = []
  for (const m of missions || []) if (m?.kind === 'pair' && m.data?.word) out.push(m.data.word)
  return out
}

/**
 * Plan a whole round: groups with their word, one mission row per guest (in api.addMissions shape)
 * and the updated list of words this party has used.
 */
export function buildPairRound({ playerIds, round, usedWords = [], avoid, rng = Math.random }) {
  const ids = makeGroups(playerIds, { avoid, rng })
  const words = pickWords(ids.length, usedWords, rng)
  const groups = ids.map((g, i) => ({ word: words[i], playerIds: g }))
  const missions = []
  for (const g of groups) {
    for (const id of g.playerIds) {
      missions.push({
        playerId: id,
        kind: 'pair',
        round,
        title: 'Eşini bul',
        detail: 'Aynı gizli kelime kimdeyse onu bul.',
        points: 0,
        data: { word: g.word, partnerIds: g.playerIds.filter((x) => x !== id), round },
      })
    }
  }
  // once every word has been used the memory starts over with this round's words
  const known = new Set(usedWords)
  const wrapped = words.some((w) => known.has(w))
  const nextUsed = wrapped ? [...words] : [...new Set([...usedWords, ...words])]
  return { round, groups, missions, usedWords: nextUsed }
}

// ---------------------------------------------------------------- pair: reading the state

/** My pair mission for a round (the oldest one, should a retry ever have written it twice). */
export function findPairMission(missions, playerId, round) {
  let hit = null
  for (const m of missions || []) {
    if (m?.kind !== 'pair' || m.player_id !== playerId || Number(m.round) !== round) continue
    if (!hit || byCreated(m, hit) < 0) hit = m
  }
  return hit
}

export function foundEvent(events, playerId, round) {
  const ref = pairRef(round)
  for (const e of events || []) {
    if (e.kind === 'pair_found' && e.player_id === playerId && e.ref === ref) return e
  }
  return null
}

/** Wrong guesses of one guest in one round, on the server clock. */
export function missInfo(events, playerId, round) {
  const ref = pairRef(round)
  let count = 0
  let last = 0
  for (const e of events || []) {
    if (e.kind !== 'pair_miss' || e.player_id !== playerId || e.ref !== ref) continue
    count += 1
    last = Math.max(last, ms(e.created_at))
  }
  const left = Math.max(0, MAX_MISSES - count)
  return { count, left, locked: left === 0, until: count && left ? last + MISS_COOLDOWN_MS : 0 }
}

/** How many other groups were already found in this round: 0 means "we would be first". */
export function pairRank(missions, events, round, myWord) {
  const wordOf = new Map()
  for (const m of missions || []) {
    if (m?.kind === 'pair' && Number(m.round) === round && m.data?.word) wordOf.set(m.player_id, m.data.word)
  }
  const ref = pairRef(round)
  const found = new Set()
  for (const e of events || []) {
    if (e.kind !== 'pair_found' || e.ref !== ref) continue
    const w = wordOf.get(e.player_id)
    if (w && w !== myWord) found.add(w)
  }
  return found.size
}

/** { groups, found } for the round: how many words are out there and how many were matched. */
export function roundProgress(missions, events, round) {
  const wordOf = new Map()
  for (const m of missions || []) {
    if (m?.kind === 'pair' && Number(m.round) === round && m.data?.word) wordOf.set(m.player_id, m.data.word)
  }
  const ref = pairRef(round)
  const found = new Set()
  for (const e of events || []) {
    if (e.kind !== 'pair_found' || e.ref !== ref) continue
    const w = wordOf.get(e.player_id)
    if (w) found.add(w)
  }
  return { groups: new Set(wordOf.values()).size, found: found.size }
}

/**
 * What the pair card shows for me.
 * state: none (no round yet) | dealing | out (round runs without me) | active | found
 */
export function pairView(party, now) {
  const doc = party?.docs?.pairs?.data
  const round = Number(doc?.round) || 0
  const startedAt = ms(doc?.startedAt)
  const me = party?.me
  if (!round) return { state: 'none', round: 0, startedAt: 0 }
  const mission = me ? findPairMission(party.missions, me.id, round) : null
  if (!mission) {
    const fresh = startedAt > 0 && now - startedAt < DEALING_GRACE_MS
    return { state: fresh ? 'dealing' : 'out', round, startedAt }
  }
  const partnerIds = mission.data?.partnerIds || []
  const base = { round, startedAt, mission, word: mission.data?.word || '', partnerIds, trio: partnerIds.length > 1 }
  const ev = foundEvent(party.events, me.id, round)
  if (mission.status === 'done' || ev) {
    return {
      ...base,
      state: 'found',
      partnerId: ev?.data?.partner ?? partnerIds[0] ?? null,
      points: Number(ev?.data?.points ?? mission.points) || 0,
    }
  }
  if (mission.status !== 'active') return { state: 'out', round, startedAt }
  return { ...base, state: 'active', miss: missInfo(party.events, me.id, round) }
}

/**
 * Who I may tap in the "found them" sheet: not me, not guests without a word this round, and
 * (unless my word is shared by three) not guests who are already matched, because my partner
 * cannot be one of those. Hiding them never reveals who my partner is.
 */
export function guessExclude(party, view) {
  const out = []
  const meId = party?.me?.id
  for (const p of party?.players || []) {
    if (p.id === meId) {
      out.push(p.id)
      continue
    }
    const m = findPairMission(party.missions, p.id, view.round)
    if (!m) out.push(p.id)
    else if (!view.trio && m.status === 'done') out.push(p.id)
  }
  return out
}

// ---------------------------------------------------------------- solo: dealing

export function mySolo(missions, playerId) {
  return (missions || []).filter((m) => m?.kind === 'solo' && m.player_id === playerId).sort(byCreated)
}

function candidates(mine, others) {
  const used = new Set(mine.map((m) => m.data?.poolId).filter(Boolean))
  const left = SOLO_POOL.filter((t) => !used.has(t.id))
  const ok = left.filter((t) => others >= (t.min ?? 1))
  return { used, left, ok }
}

/** ok | waiting (missions left, but they need more guests) | exhausted */
export function soloSupply(mine, others) {
  const { left, ok } = candidates(mine, others)
  if (!left.length) return 'exhausted'
  return ok.length ? 'ok' : 'waiting'
}

/**
 * Choose my next solo mission. `mine` = every solo row I ever had, oldest first.
 * Never repeats a pool entry, starts gently, avoids two of the same mechanic in a row and
 * spreads the "find out about {name}" targets over the guest list.
 * Resolves { mission, exhausted, waiting }: `mission` is in api.addMissions shape, or null.
 */
export function pickSolo({ meId, players, mine, rng = Math.random }) {
  const others = (players || []).filter((p) => p.id !== meId)
  const { used, left, ok } = candidates(mine, others.length)
  if (!left.length) return { mission: null, exhausted: true, waiting: false }
  if (!ok.length) return { mission: null, exhausted: false, waiting: true }

  let pool = ok
  if (!used.size) {
    const gentle = pool.filter((t) => t.start)
    if (gentle.length) pool = gentle
  } else {
    const last = mine[mine.length - 1]?.data?.type
    const varied = pool.filter((t) => t.type !== last)
    if (varied.length) pool = varied
  }
  const def = pool[Math.floor(rng() * pool.length)]

  let target = null
  if (def.type === 'learn') {
    const asked = new Map()
    for (const m of mine) if (m.data?.targetId) asked.set(m.data.targetId, (asked.get(m.data.targetId) || 0) + 1)
    const least = Math.min(...others.map((p) => asked.get(p.id) || 0))
    const fresh = others.filter((p) => (asked.get(p.id) || 0) === least)
    target = fresh[Math.floor(rng() * fresh.length)]
  }

  const data = { poolId: def.id, type: def.type, worth: def.points }
  if (target) data.targetId = target.id
  if (def.auto) data.auto = def.auto
  return {
    exhausted: false,
    waiting: false,
    mission: {
      playerId: meId,
      kind: 'solo',
      round: 0,
      title: target ? def.title.replace('{name}', target.name) : def.title,
      detail: def.detail || null,
      points: 0,
      data,
    },
  }
}

/** Is an auto mission satisfied? True when something of mine is newer than the mission. */
export function autoSatisfied(mission, { meId, photos, quotes, events }) {
  const since = ms(mission?.created_at)
  const kind = mission?.data?.auto
  const mineAfter = (row) => row.player_id === meId && ms(row.created_at) > since
  if (kind === 'photo') return (photos || []).some(mineAfter)
  if (kind === 'quote') return (quotes || []).some(mineAfter)
  if (kind === 'draw') return (events || []).some((e) => e.kind === 'draw' && mineAfter(e))
  return false
}

/** What the solo card shows for me. */
export function soloView(party) {
  const me = party?.me
  if (!me) return { current: null, extra: [], mine: [], supply: 'ok' }
  const mine = mySolo(party.missions, me.id)
  const active = mine.filter((m) => m.status === 'active')
  const others = (party.players || []).filter((p) => p.id !== me.id).length
  return { current: active[0] || null, extra: active.slice(1), mine, supply: soloSupply(mine, others) }
}

// ---------------------------------------------------------------- points

/** Map of playerId -> points: the sum of `points` over that guest's done missions. */
export function pointsByPlayer(missions) {
  const map = new Map()
  for (const m of missions || []) {
    if (m?.status !== 'done') continue
    const pts = Number(m.points) || 0
    if (pts > 0) map.set(m.player_id, (map.get(m.player_id) || 0) + pts)
  }
  return map
}

/** Everyone at the party with their points, best first. Equal points share a place. */
export function leaderboard(players, missions) {
  const pts = pointsByPlayer(missions)
  const done = new Map()
  for (const m of missions || []) if (m?.status === 'done') done.set(m.player_id, (done.get(m.player_id) || 0) + 1)
  const rows = (players || []).map((p) => ({ player: p, points: pts.get(p.id) || 0, done: done.get(p.id) || 0 }))
  rows.sort((a, b) => b.points - a.points || b.done - a.done || String(a.player.name).localeCompare(String(b.player.name), 'tr'))
  let place = 0
  rows.forEach((row, i) => {
    if (i === 0 || row.points !== rows[i - 1].points) place = i + 1
    row.place = place
  })
  return rows
}

/** My finished missions, newest first. */
export function myHistory(missions, playerId) {
  const when = (m) => ms(m.done_at) || ms(m.created_at)
  return (missions || [])
    .filter((m) => m?.player_id === playerId && m.status === 'done')
    .sort((a, b) => when(b) - when(a))
}

/** Home tile: { subtitle, badge, highlight }. */
export function tileInfo(party, now) {
  const me = party?.me
  if (!me) return {}
  const points = pointsByPlayer(party.missions).get(me.id) || 0
  const pair = pairView(party, now)
  const solo = soloView(party)
  const out = {}
  if (points > 0) out.badge = `${points} puan`
  if (pair.state === 'active') {
    out.subtitle = 'Eşini bul · aktif'
    if (pair.startedAt && now - pair.startedAt < 3 * 60 * 1000) out.highlight = true
  } else if (solo.current) {
    out.subtitle = '1 görev seni bekliyor'
  } else if (solo.supply === 'exhausted') {
    out.subtitle = 'Hepsi tamam'
  } else {
    out.subtitle = 'Gizli görevlerin burada'
  }
  return out
}
