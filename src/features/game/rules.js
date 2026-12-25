// The pure rules of Kings: deck, turn order, what each card does, mates, the reaction race.
// No imports on purpose: this file runs under plain `node` (see rules.test.mjs).
//
// Every transition is a function (doc, args) -> new doc, or undefined when the transition is no
// longer valid on that doc. logic.js feeds them to api.putDoc, so two phones acting at the same
// moment can never draw two cards or pass two turns.
//
// Events are never written from here. A transition appends the events it implies to doc.outbox
// (with onceKeys derived from the draw id); the phone that made the change sends them right away
// and every other phone re-sends whatever is still missing a few seconds later. Duplicates are
// dropped by the onceKey, so nothing is lost and nothing is logged twice.

export const TURN_SKIP_MS = 25000 // turn player has not drawn: everyone may pass the turn
export const CARD_CLOSE_MS = 60000 // drawn card not resolved: everyone may close it
export const RESULT_HOLD_MS = 8000 // race result on screen: everyone may continue
export const RACE_LEAD_MS = 3000 // "3, 2, 1" so slow phones have the card before the button goes live
export const RACE_END_MS = 8000 // the race is over this long after the draw
export const RACE_GRACE_MS = 900 // let taps that are still in flight land before finalising
export const MAX_RULES = 4
export const RULE_MAX = 80
export const OUTBOX_KEEP = 4

export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
export const SUITS = ['S', 'H', 'D', 'C']
export const SUIT_GLYPH = { S: '♠', H: '♥', D: '♦', C: '♣' }

/**
 * kind: auto  the drawer just confirms
 *       pick  the drawer chooses a person
 *       rule  the drawer writes a rule
 *       race  nobody controls it, the phones race
 */
export const CARDS = {
  A: {
    title: 'Waterfall',
    tone: 'frost',
    kind: 'auto',
    desc: 'Herkes aynı anda içmeye başlar. Önce kartı çeken bırakır, sonra sırayla diğerleri. Senden önceki bırakmadan bırakamazsın.',
    cta: 'Herkes bitirdi',
  },
  2: {
    title: 'Two is you',
    tone: 'berry',
    kind: 'pick',
    desc: 'Kartı çeken birini seçer. Seçilen 2 yudum içer.',
    cta: 'Birini seç',
    pickTitle: 'Kim içiyor?',
    sips: 2,
  },
  3: {
    title: 'Three is me',
    tone: 'berry',
    kind: 'auto',
    desc: 'Kartı çeken içer. 2 yudum.',
    cta: 'İçtim',
  },
  4: {
    title: 'Four is floor',
    tone: 'pine',
    kind: 'pick',
    desc: 'Herkes yere dokunur. En son dokunan 1 yudum içer.',
    cta: 'En son kim dokundu?',
    pickTitle: 'Yere en son kim dokundu?',
    pickSelf: true,
    sips: 1,
  },
  5: {
    title: 'Five is guys',
    tone: 'frost',
    kind: 'auto',
    desc: 'Guys takımı 1 yudum içer.',
    cta: 'İçildi',
  },
  6: {
    title: 'Six is chicks',
    tone: 'berry',
    kind: 'auto',
    desc: 'Chicks takımı 1 yudum içer.',
    cta: 'İçildi',
  },
  7: {
    title: 'Seven is heaven',
    tone: 'aurora',
    kind: 'race',
    desc: 'Masadaki herkesin telefonunda bir buton çıkar. En son basan içer, hiç basmayan da.',
  },
  8: {
    title: 'Eight is mate',
    tone: 'pine',
    kind: 'pick',
    desc: 'Kartı çeken bir mate seçer. Deste bitene kadar biri içerse diğeri de içer.',
    cta: 'Mate seç',
    pickTitle: 'Mate’in kim olsun?',
    sips: 0,
  },
  9: {
    title: 'Nine is rhyme',
    tone: 'pine',
    kind: 'pick',
    desc: 'Kartı çeken bir kelime söyler, sırayla herkes kafiyeli bir kelime bulur. İlk takılan 1 yudum içer.',
    cta: 'Kim takıldı?',
    pickTitle: 'Kafiye kimde koptu?',
    pickSelf: true,
    sips: 1,
  },
  10: {
    title: 'Categories',
    tone: 'pine',
    kind: 'pick',
    desc: 'Sırayla herkes kategoriden bir şey söyler. Takılan ya da tekrar eden 1 yudum içer.',
    cta: 'Kim takıldı?',
    pickTitle: 'Kim takıldı?',
    pickSelf: true,
    sips: 1,
  },
  J: {
    title: 'Make a rule',
    tone: 'frost',
    kind: 'rule',
    desc: 'Kartı çeken bir kural koyar. Kuralı bozan her seferinde 1 yudum içer.',
    cta: 'Kuralı koy',
  },
  Q: {
    title: 'Question master',
    tone: 'frost',
    kind: 'auto',
    desc: 'Kartı çeken Question Master olur. Onun sorusuna cevap veren 1 yudum içer. Bir sonraki Q’ya kadar.',
    cta: 'Question Master benim',
  },
  K: {
    title: 'King',
    tone: 'gold',
    kind: 'auto',
    desc: 'Kartı çeken bardağından ortadaki kupaya döker. Dördüncü King’i çeken kupayı içer.',
    cta: 'Döktüm',
  },
  JOKER: {
    title: 'Cheers',
    tone: 'aurora',
    kind: 'auto',
    desc: 'Herkes kadeh kaldırır, 1 yudum. Joker takımı 2 yudum.',
    cta: 'Şerefe',
  },
}

export const CARD_ORDER = [...RANKS, 'JOKER']

export const CATEGORIES = [
  'Pizza malzemeleri',
  'Türkiye’deki şehirler',
  'Araba markaları',
  'Meyveler',
  'Dizi karakterleri',
  'Futbol takımları',
  'Yılbaşı filmleri',
  'Türkçe pop şarkıcıları',
  'Kahvaltıda yenenler',
  'Abur cuburlar',
  'Avrupa başkentleri',
  'Çizgi film karakterleri',
  'Meslekler',
  'Kokteyller',
  'Dondurma çeşitleri',
  'Hayvanat bahçesindeki hayvanlar',
  'Telefondaki uygulamalar',
  'Mutfaktaki eşyalar',
  'Spor dalları',
  'Müzik aletleri',
  'Süper kahramanlar',
  'Netflix dizileri',
  'İstanbul’un semtleri',
  'Tatlılar',
  'Kutu oyunları',
  'Havalimanında görülen şeyler',
  'Sokak lezzetleri',
  'Bira markaları',
  'Harry Potter karakterleri',
  'Okuldaki dersler',
  'Video oyunları',
  'Tatil beldeleri',
  'Çorba çeşitleri',
  'Kışın giyilenler',
  'Türk yemekleri',
  'Ünlü futbolcular',
  'Yılbaşı sofrasında olanlar',
  'Makarna çeşitleri',
  'Kahve çeşitleri',
  'Disney filmleri',
  'Erasmus şehirleri',
  'IKEA’da satılanlar',
  'Çayın yanında yenenler',
  'Bayrağında kırmızı olan ülkeler',
]

export const RHYME_WORDS = [
  'kar',
  'çam',
  'masa',
  'balon',
  'kedi',
  'kalem',
  'deniz',
  'bulut',
  'çorap',
  'kapı',
  'gece',
  'nar',
  'bal',
  'taş',
  'göl',
  'dağ',
  'çay',
  'tuz',
  'kule',
  'para',
  'araba',
  'çiçek',
  'tabak',
  'pasta',
  'gemi',
  'salon',
  'şeker',
  'bardak',
  'kazak',
  'mum',
  'kutu',
  'elma',
  'yıldız',
  'ışık',
  'şarkı',
  'kış',
]

export const RULE_IDEAS = [
  'İsim söylemek yok',
  'Sol elle içilir',
  'Konuşmadan önce “ho ho ho” de',
  'Evet ve hayır demek yok',
  'Parmakla göstermek yok',
  'İngilizce kelime kullanan içer',
  'İçmeden önce bardağı masaya vur',
]

// ---------------------------------------------------------------- deck

export function makeDeck() {
  const deck = []
  for (const suit of SUITS) for (const rank of RANKS) deck.push(rank + suit)
  deck.push('JOKER1', 'JOKER2')
  return deck
}

export function parseCard(code) {
  if (code.startsWith('JOKER')) return { rank: 'JOKER', suit: null }
  return { rank: code.slice(0, -1), suit: code.slice(-1) }
}

/** Fisher-Yates. Returns a new array. */
export function shuffle(list, rng = Math.random) {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = a[i]
    a[i] = a[j]
    a[j] = tmp
  }
  return a
}

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
function rid(rng, n) {
  let s = ''
  for (let i = 0; i < n; i += 1) s += ALPHABET[Math.floor(rng() * ALPHABET.length)]
  return s
}

// ---------------------------------------------------------------- table and turns

export function isSeated(player) {
  return !!player && !!player.in_game && !player.removed
}

function bySeat(a, b) {
  const sa = a.seat ?? Number.MAX_SAFE_INTEGER
  const sb = b.seat ?? Number.MAX_SAFE_INTEGER
  if (sa !== sb) return sa - sb
  const ca = String(a.created_at ?? '')
  const cb = String(b.created_at ?? '')
  if (ca !== cb) return ca < cb ? -1 : 1
  return String(a.id) < String(b.id) ? -1 : 1
}

/** Everyone sitting at the table, in seat order. */
export function seatOrder(players) {
  return players.filter(isSeated).sort(bySeat)
}

/**
 * Who plays after `currentId`: the next seat that is at the table, wrapping around. Works when
 * the current player has left the table or was removed (their seat still marks the position).
 * Returns null when nobody is at the table.
 */
export function nextTurn(currentId, players) {
  const all = players.slice().sort(bySeat)
  const at = all.findIndex((p) => p.id === currentId)
  if (at === -1) return seatOrder(players)[0]?.id ?? null
  for (let step = 1; step <= all.length; step += 1) {
    const p = all[(at + step) % all.length]
    if (isSeated(p)) return p.id
  }
  return null
}

// ---------------------------------------------------------------- mates

export function matesOf(id, mates) {
  const out = []
  for (const pair of mates || []) {
    if (pair[0] === id && !out.includes(pair[1])) out.push(pair[1])
    else if (pair[1] === id && !out.includes(pair[0])) out.push(pair[0])
  }
  return out
}

/**
 * Add the "your mate drank, so do you" drinks. One hop only: a mate drink never triggers another,
 * someone already drinking in this batch gets nothing extra, and a mate gets at most one per batch.
 * `active`: optional Set of ids that are at the table (mates on a break are left alone).
 */
export function expandMates(drinks, mates, active) {
  const primary = new Set(drinks.map((d) => d.p))
  const extra = new Map()
  for (const d of drinks) {
    for (const m of matesOf(d.p, mates)) {
      if (primary.has(m)) continue
      if (active && !active.has(m)) continue
      const sips = d.why === 'kingscup' ? 1 : d.sips
      const prev = extra.get(m)
      if (!prev || prev.sips < sips) extra.set(m, { p: m, sips, why: 'mate', by: d.p })
    }
  }
  return [...drinks, ...extra.values()]
}

// ---------------------------------------------------------------- events (as api.addEvents wants them)

function ev(kind, playerId, ref, data, onceKey) {
  return { kind, playerId, ref, data, onceKey }
}

function drinkEvents(drinks, ref, keyBase) {
  return drinks.map((d) =>
    ev('drink', d.p, ref, { sips: d.sips, why: d.why, by: d.by ?? null }, `${keyBase}:${d.p}:${d.why}`),
  )
}

function pushOut(outbox, entry) {
  if (!entry.events.length) return outbox || []
  return [...(outbox || []), entry].slice(-OUTBOX_KEEP)
}

/** Drinks reported outside a card (rule broken, answered the Question Master), mates included. */
export function reportEvents({ target, why, by, ref, keyBase, mates, active, note }) {
  const drinks = expandMates([{ p: target, sips: 1, why, by: by === target ? null : by }], mates, active)
  const events = drinkEvents(drinks, ref ?? null, keyBase)
  if (note) events[0].data.note = note
  return events
}

// ---------------------------------------------------------------- transitions

function freshDeck(doc, now, rng, notice) {
  const deckNo = (doc.deckNo || 0) + 1
  return {
    ...doc,
    deckNo,
    deck: shuffle(makeDeck(), rng),
    kings: 0,
    mates: [],
    notice: notice ? { kind: 'reshuffle', deckNo, n: doc.drawCount || 0, at: now } : null,
  }
}

export function newGame({ players, starterId, now, rng = Math.random }) {
  const order = seatOrder(players)
  const first = order.some((p) => p.id === starterId) ? starterId : (order[0]?.id ?? null)
  return freshDeck(
    {
      v: 1,
      status: 'playing',
      gameId: rid(rng, 6),
      startedAt: now,
      deckNo: 0,
      card: null,
      last: null,
      turnPlayerId: first,
      turnAt: now,
      drawCount: 0,
      rules: [],
      qm: null,
      qmRef: null,
      outbox: [],
    },
    now,
    rng,
    false,
  )
}

export function idleGame() {
  return { v: 1, status: 'idle', turnPlayerId: null, drawCount: 0, kings: 0 }
}

/** Lobby -> playing. Aborts when a game is already running (someone else pressed start first). */
export function start(doc, { players, starterId, now, rng = Math.random }) {
  if (doc && doc.status === 'playing') return undefined
  if (seatOrder(players).length < 2) return undefined
  return newGame({ players, starterId, now, rng })
}

/** Host reset: fresh deck, same players. A running game keeps running, a lobby stays a lobby. */
export function reset(doc, { players, now, rng = Math.random }) {
  if (!doc || doc.status !== 'playing') return idleGame()
  return newGame({ players, starterId: null, now, rng })
}

/** The turn player draws the top card. */
export function draw(doc, { playerId, seated = [], now, rng = Math.random }) {
  if (!doc || doc.status !== 'playing' || doc.card) return undefined
  if (!playerId || doc.turnPlayerId !== playerId) return undefined
  const base = doc.deck && doc.deck.length ? doc : freshDeck(doc, now, rng, true)
  const deck = base.deck.slice()
  const code = deck.pop()
  const { rank, suit } = parseCard(code)
  const n = (base.drawCount || 0) + 1
  const id = `${n.toString(36)}${rid(rng, 6)}`
  const kings = (base.kings || 0) + (rank === 'K' ? 1 : 0)
  const card = { id, code, rank, suit, n, by: playerId, at: now, seated: seated.slice() }
  if (rank === 'K') card.kingNo = kings
  if (rank === '10') card.pick = Math.floor(rng() * CATEGORIES.length)
  return {
    ...base,
    deck,
    card,
    kings,
    drawCount: n,
    outbox: pushOut(base.outbox, {
      id: `d:${id}`,
      at: now,
      events: [ev('draw', playerId, id, { rank, suit, n }, `draw:${id}`)],
    }),
  }
}

/** New suggested word (9) or category (10) on the open card. */
export function reroll(doc, { drawId, rng = Math.random }) {
  const card = doc?.card
  if (!card || card.id !== drawId) return undefined
  const size = card.rank === '10' ? CATEGORIES.length : card.rank === '9' ? RHYME_WORDS.length : 0
  if (!size) return undefined
  let pick = Math.floor(rng() * size)
  if (pick === card.pick) pick = (pick + 1) % size
  return { ...doc, card: { ...card, pick } }
}

/**
 * Who lost the race. `taps`: [{ p, t }] in server order (t = ms). Only people who were at the
 * table when the card was drawn and still are count. The last one to tap drinks (when at least
 * two tapped), and so does everyone who never tapped.
 */
export function raceResult(card, taps, players) {
  const byId = new Map(players.map((p) => [p.id, p]))
  const racers = (card.seated || []).filter((id) => isSeated(byId.get(id)))
  const seen = new Set()
  const order = []
  for (const tap of taps || []) {
    if (seen.has(tap.p) || !racers.includes(tap.p)) continue
    seen.add(tap.p)
    order.push(tap)
  }
  const missed = racers.filter((id) => !seen.has(id))
  const losers = missed.slice()
  if (order.length >= 2) losers.push(order[order.length - 1].p)
  const t0 = order[0]?.t
  return {
    order: order.map((tap) => ({
      p: tap.p,
      gap: Number.isFinite(tap.t) && Number.isFinite(t0) ? Math.max(0, Math.round(tap.t - t0)) : null,
    })),
    missed,
    losers,
  }
}

function raceDrinks(result) {
  return result.losers.map((p) => ({ p, sips: 1, why: '7', by: null }))
}

/** Race over: put the result on the card (it stays open until someone continues). Exactly once. */
export function finalizeRace(doc, { drawId, taps, players, now }) {
  const card = doc?.card
  if (!doc || doc.status !== 'playing' || !card || card.id !== drawId) return undefined
  if (card.rank !== '7' || card.result) return undefined
  const result = raceResult(card, taps, players)
  const active = new Set(seatOrder(players).map((p) => p.id))
  const drinks = expandMates(raceDrinks(result), doc.mates, active)
  return {
    ...doc,
    card: { ...card, result: { ...result, at: now } },
    outbox: pushOut(doc.outbox, { id: `r:${card.id}`, at: now, events: drinkEvents(drinks, card.id, `drink:${card.id}`) }),
  }
}

/**
 * Close the open card, apply what it does and pass the turn.
 * choice: { target } for pick cards, { text } for a rule, { taps } for a race closed before its result.
 * force: someone else is closing it (timeout, host, drawer left): a missing choice is not an error.
 */
export function resolve(doc, { drawId, choice = {}, players = [], now = 0, rng = Math.random, force = false }) {
  const card = doc?.card
  if (!doc || doc.status !== 'playing' || !card || card.id !== drawId) return undefined
  // a rank this build does not know (should never happen) is simply closed without an outcome
  const def = CARDS[card.rank] || { kind: 'auto' }

  const seated = seatOrder(players)
  const active = new Set(seated.map((p) => p.id))
  const byId = new Map(players.map((p) => [p.id, p]))
  const by = card.by
  const blame = (p) => (p === by ? null : by)
  const next = { ...doc }
  const last = { id: card.id, rank: card.rank, suit: card.suit, by, at: now }
  const events = []
  let drinks = []

  if (def.kind === 'pick') {
    const target = choice.target
    const ok = !!target && byId.has(target) && !byId.get(target).removed && (def.pickSelf || target !== by)
    if (ok) {
      last.target = target
      events.push(ev('pick', by, card.id, { target, rank: card.rank }, `pick:${card.id}`))
      if (card.rank === '8') {
        events.push(ev('mate', by, card.id, { mate: target }, `mate:${card.id}`))
        const known = (doc.mates || []).some((m) => (m[0] === by && m[1] === target) || (m[0] === target && m[1] === by))
        if (!known) next.mates = [...(doc.mates || []), [by, target]]
      } else {
        drinks = [{ p: target, sips: def.sips, why: card.rank, by: blame(target) }]
      }
    } else if (force) {
      last.skipped = true
    } else {
      return undefined
    }
  } else if (def.kind === 'rule') {
    const text = cleanRule(choice.text)
    if (text) {
      last.text = text
      next.rules = [...(doc.rules || []), { id: card.id, text, by, at: now }].slice(-MAX_RULES)
      events.push(ev('rule', by, card.id, { text }, `rule:${card.id}`))
    } else if (force) {
      last.skipped = true
    } else {
      return undefined
    }
  } else if (def.kind === 'race') {
    if (card.result) {
      last.losers = card.result.losers
    } else {
      const result = raceResult(card, choice.taps || [], players)
      last.losers = result.losers
      drinks = raceDrinks(result)
    }
  } else if (card.rank === 'A') {
    drinks = seated.map((p) => ({ p: p.id, sips: 3, why: 'A', by: blame(p.id) }))
  } else if (card.rank === '3') {
    drinks = [{ p: by, sips: 2, why: '3', by: null }]
  } else if (card.rank === '5' || card.rank === '6') {
    const team = card.rank === '5' ? 'guys' : 'chicks'
    drinks = seated.filter((p) => p.team === team).map((p) => ({ p: p.id, sips: 1, why: card.rank, by: blame(p.id) }))
  } else if (card.rank === 'JOKER') {
    drinks = seated.map((p) => ({ p: p.id, sips: p.team === 'joker' ? 2 : 1, why: 'JOKER', by: blame(p.id) }))
  } else if (card.rank === 'Q') {
    next.qm = by
    next.qmRef = card.id
    events.push(ev('qm', by, card.id, {}, `qm:${card.id}`))
  } else if (card.rank === 'K') {
    last.kingNo = card.kingNo
    if (card.kingNo >= 4) {
      events.push(ev('kingscup', by, card.id, {}, `kingscup:${card.id}`))
      drinks = [{ p: by, sips: 5, why: 'kingscup', by: null }]
    }
  }

  // mates are expanded against the pairs as they were before this card (a new mate does not drink yet)
  events.push(...drinkEvents(expandMates(drinks, doc.mates, active), card.id, `drink:${card.id}`))

  next.card = null
  next.last = last
  next.turnPlayerId = nextTurn(doc.turnPlayerId ?? by, players)
  next.turnAt = now
  next.outbox = pushOut(doc.outbox, { id: `r:${card.id}`, at: now, events })
  if (!next.deck || next.deck.length === 0) return freshDeck(next, now, rng, true)
  return next
}

/**
 * Pass the turn without drawing.
 * expect / expectAt: only if the turn is still the one the caller saw (two people tapping "skip"
 *   at the same moment pass it once).
 * onlyIfAway: only when the turn player is not at the table any more.
 */
export function passTurn(doc, { players, now, expect, expectAt, onlyIfAway = false }) {
  if (!doc || doc.status !== 'playing' || doc.card) return undefined
  if (expect !== undefined && doc.turnPlayerId !== expect) return undefined
  if (expectAt !== undefined && doc.turnAt !== expectAt) return undefined
  const holder = players.find((p) => p.id === doc.turnPlayerId)
  if (onlyIfAway && isSeated(holder)) return undefined
  const nextId = nextTurn(doc.turnPlayerId, players)
  if (nextId === null && doc.turnPlayerId === null) return undefined
  if (onlyIfAway && nextId === null) return undefined
  return { ...doc, turnPlayerId: nextId, turnAt: now }
}

export function removeRule(doc, { ruleId }) {
  if (!doc || !(doc.rules || []).some((r) => r.id === ruleId)) return undefined
  return { ...doc, rules: doc.rules.filter((r) => r.id !== ruleId) }
}

export function cleanRule(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, RULE_MAX)
}

// ---------------------------------------------------------------- reading the log

function tapTime(e) {
  const t = Date.parse(e.created_at)
  return Number.isFinite(t) ? t : NaN
}

/** Taps of one race in the server's order (created_at, then id): [{ p, t }]. */
export function collectTaps(events, drawId) {
  const rows = []
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i]
    if (e.kind === 'tap' && e.ref === drawId && e.player_id) rows.push(e)
  }
  rows.sort((a, b) => {
    const ta = tapTime(a)
    const tb = tapTime(b)
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb
    if (a.created_at !== b.created_at) return String(a.created_at) < String(b.created_at) ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  return rows.map((e) => ({ p: e.player_id, t: tapTime(e) }))
}

/** Sips per player from the drink events: [{ id, sips, drinks }] biggest first. */
export function scoreboard(events) {
  const map = new Map()
  for (const e of events) {
    if (e.kind !== 'drink' || !e.player_id) continue
    const sips = Number(e.data?.sips) || 0
    const row = map.get(e.player_id) || { id: e.player_id, sips: 0, drinks: 0 }
    row.sips += sips
    row.drinks += 1
    map.set(e.player_id, row)
  }
  return [...map.values()].sort((a, b) => b.sips - a.sips || b.drinks - a.drinks)
}

/** Stable 0..max-1 number from an id, so each phone waits a different time before a retry. */
export function stableJitter(id, max) {
  let h = 0
  const s = String(id ?? '')
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return max > 0 ? h % max : 0
}
