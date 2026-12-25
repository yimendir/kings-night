// Render smoke test: every state of the game UI is rendered to a string (no browser, no server)
// to catch crashes and missing copy. See smoke.config.mjs for how to run it.
import assert from 'node:assert/strict'
import { renderToString } from 'react-dom/server'
import GameScreen, { Overlay, tile } from '../index.jsx'
import { LegendSheet, ScoreSheet } from '../sheets.jsx'
import { PickSheet } from '../bits.jsx'
import { clearAlerts, scanDrinks } from '../alerts.js'
import * as R from '../rules.js'
import { setParty } from './smoke.store.js'
import { setRoute } from './smoke.router.js'

globalThis.document = { body: {} }
globalThis.window = globalThis // toast() schedules its own removal with window.setTimeout
const T0 = Date.UTC(2026, 11, 25, 21, 0, 0)
globalThis.__now = T0

const TEAMS = ['guys', 'chicks', 'joker']
const NAMES = ['Deniz', 'Ali', 'Zeynep', 'Mert', 'Elif', 'Can', 'İpek']
const EMOJI = ['🦊', '🐻', '🦉', '🐧', '🦌', '🐿️', '🦔']

function people(seated = 5) {
  return NAMES.map((name, i) => ({
    id: `p${i + 1}`,
    name,
    team: TEAMS[i % 3],
    emoji: EMOJI[i],
    seat: i + 1,
    in_game: i < seated,
    removed: false,
    created_at: `2026-12-25T19:00:0${i}Z`,
  }))
}

function makeParty({ meId = 'p1', players = people(), game, events = [], isHost = false, ready = true } = {}) {
  const live = players.filter((p) => !p.removed)
  return {
    ready,
    status: ready ? 'ready' : 'loading',
    code: 'TEST',
    party: { code: 'TEST', name: 'Test', wrapped_open: false, settings: {}, rev: 1 },
    me: meId ? live.find((p) => p.id === meId) || null : null,
    players: live,
    gamePlayers: live.filter((p) => p.in_game),
    playersById: Object.fromEntries(players.map((p) => [p.id, p])),
    docs: game ? { game: { version: 3, data: game } } : {},
    events,
    missions: [],
    photos: [],
    quotes: [],
    isHost,
    online: ['p1', 'p2'],
  }
}

let renders = 0
function html(node, party) {
  setParty(party)
  renders += 1
  const out = renderToString(node).replace(/<!-- -->/g, '')
  if (process.env.SMOKE_DUMP && renders % Number(process.env.SMOKE_DUMP) === 0) console.log(`\n--- ${renders}\n${out}`)
  return out
}
const screen = (party) => html(<GameScreen />, party)
const overlay = (party) => html(<Overlay />, party)
function has(out, ...needles) {
  for (const n of needles) assert.ok(out.includes(n), `expected to find “${n}”`)
}
function hasNot(out, ...needles) {
  for (const n of needles) assert.ok(!out.includes(n), `did not expect “${n}”`)
}

const rng = () => 0.42
const base = () => R.newGame({ players: people(), starterId: 'p1', now: T0, rng })

// ---- loading, not joined, lobby
has(screen(makeParty({ ready: false })), 'kn-spinner')
has(screen(makeParty({ meId: null })), 'Önce partiye katıl')
let out = screen(makeParty())
has(out, 'Masa kuruluyor', 'Oyunu başlat', 'Masadayım', 'Ara verdim', 'Deniz', 'Elif', '5 kişi', 'Bu gece')
hasNot(out, 'disabled=""')
out = screen(makeParty({ players: people(1) }))
has(out, 'en az 2 kişi', 'disabled=""')
out = screen(makeParty({ players: people(0) }))
has(out, 'Masa boş', 'önce masaya otur')
out = screen(makeParty({ game: R.idleGame() }))
has(out, 'Oyunu başlat')
assert.deepEqual(tile(makeParty()), { subtitle: 'Henüz başlamadı' })
assert.deepEqual(tile(makeParty({ game: R.idleGame() })), { subtitle: 'Henüz başlamadı' })

// ---- table
let g = base()
out = screen(makeParty({ game: g }))
has(out, 'Sıra sende', 'Kart çek', 'King’s Cup', 'Kupa boş', '54 kart kaldı', 'Deste 1')
assert.deepEqual(tile(makeParty({ game: g })), { subtitle: 'Sıra sende', badge: undefined, highlight: true })
out = screen(makeParty({ game: g, meId: 'p2' }))
has(out, 'Deniz', 'Kart çekiyor', 'sonra sen')
hasNot(out, 'Sırayı geç', 'Kart çek<', 'ara verdi')
assert.deepEqual(tile(makeParty({ game: { ...g, drawCount: 7 }, meId: 'p2' })), { subtitle: 'Sıra: Deniz', badge: 7 })
// 25 s later everyone may skip; the host always may
globalThis.__now = T0 + R.TURN_SKIP_MS + 2000
out = screen(makeParty({ game: g, meId: 'p2' }))
has(out, 'Sırayı geç', 'bir süredir çekmedi', 'saniyedir bekliyoruz', 'Deniz ara verdi')
globalThis.__now = T0
has(screen(makeParty({ game: g, meId: 'p2', isHost: true })), 'Sırayı geç')
// someone who is not at the table
out = screen(makeParty({ game: g, meId: 'p7' }))
has(out, 'Masaya otur')
// the turn player left the table
const gone = people().map((p) => (p.id === 'p1' ? { ...p, in_game: false } : p))
out = screen(makeParty({ game: g, meId: 'p2', players: gone }))
has(out, 'Sıra geçiyor', 'Sırayı geç')
out = screen(makeParty({ game: g, meId: 'p2', players: people(0) }))
has(out, 'Masada kimse yok', 'Masaya otur')
// a busy table: rules, question master, mates, crowns, a reshuffle notice, a last card
g = {
  ...base(),
  kings: 3,
  qm: 'p3',
  qmRef: 'q1',
  mates: [
    ['p1', 'p4'],
    ['p2', 'p1'],
  ],
  rules: [
    { id: 'j1', text: 'Sol elle içilir', by: 'p2', at: T0 },
    { id: 'j2', text: 'İsim söylemek yok', by: 'p1', at: T0 },
  ],
  notice: { kind: 'reshuffle', deckNo: 2, n: 0, at: T0 },
  last: { id: 'x', rank: '2', suit: 'H', by: 'p2', target: 'p5', at: T0 },
}
out = screen(makeParty({ game: g }))
has(out, 'Son King kupayı içer', 'gm-kings--hot', 'Zeynep', 'Cevap verdi', 'Sol elle içilir', 'İsim söylemek yok')
has(out, 'Mate’lerin', 'Mert', 'Yeni deste', 'Two is you', 'Ali → Elif · 2 yudum')
has(screen(makeParty({ game: { ...g, kings: 4 } })), 'Kupa içildi')
// every kind of last card has a line
for (const rank of R.CARD_ORDER) {
  const last = { id: 'x', rank, suit: rank === 'JOKER' ? null : 'S', by: 'p2', target: 'p3', text: 'Kural', losers: ['p4'], kingNo: 2, at: T0 }
  out = screen(makeParty({ game: { ...base(), last } }))
  has(out, R.CARDS[rank].title, 'Son kart')
  hasNot(out, 'undefined', 'NaN')
  has(screen(makeParty({ game: { ...base(), last: { ...last, skipped: true } } })), 'pas geçti')
}

// ---- the drawn card, for the drawer and for everyone else
const cardFor = (rank, extra = {}) => ({
  id: 'c1',
  code: rank === 'JOKER' ? 'JOKER1' : `${rank}H`,
  rank,
  suit: rank === 'JOKER' ? null : 'H',
  n: 12,
  by: 'p1',
  at: T0,
  seated: ['p1', 'p2', 'p3', 'p4', 'p5'],
  ...extra,
})
for (const rank of R.CARD_ORDER) {
  const def = R.CARDS[rank]
  const extra = rank === 'K' ? { kingNo: 2 } : rank === '10' ? { pick: 3 } : {}
  const game = { ...base(), card: cardFor(rank, extra), kings: rank === 'K' ? 2 : 0, drawCount: 12 }
  const mine = screen(makeParty({ game }))
  has(mine, def.title, 'Sen çektin', 'gm-flip', `gm-tone-${def.tone}`, 'kart kaldı')
  hasNot(mine, 'undefined', 'NaN', 'Kartı kapat')
  if (def.kind === 'auto') has(mine, def.cta)
  if (def.kind === 'pick') has(mine, def.cta, 'Pas geç')
  if (def.kind === 'rule') has(mine, 'Kuralını yaz', 'Kuralı koy', 'Sol elle içilir', 'Pas geç')
  if (def.kind === 'race') has(mine, 'Hazır ol')
  if (rank === '10') has(mine, 'Kategori', R.CATEGORIES[3], 'Başka kategori')
  if (rank === '9') has(mine, 'Kelime öner')
  if (rank === 'K') has(mine, '2. King', 'Döktüm')

  const theirs = screen(makeParty({ game, meId: 'p2' }))
  has(theirs, def.title, 'Deniz çekti')
  hasNot(theirs, 'undefined', 'NaN', 'Kartı kapat', 'Pas geç', 'Başka kategori', 'Kelime öner')
  if (def.cta && def.kind !== 'race') hasNot(theirs, `>${def.cta}<`)
  if (rank === '10') has(theirs, R.CATEGORIES[3])

  // stuck for a minute: everyone can close it
  globalThis.__now = T0 + R.CARD_CLOSE_MS + 1000
  has(screen(makeParty({ game, meId: 'p2' })), 'Kartı kapat')
  globalThis.__now = T0
  // the host can always close it
  has(screen(makeParty({ game, meId: 'p2', isHost: true })), 'Kartı kapat')
  // the drawer left the table: anyone can close it
  if (def.kind !== 'race') has(screen(makeParty({ game, meId: 'p2', players: gone })), 'Kartı kapat')
  assert.equal(tile(makeParty({ game, meId: 'p2' })).subtitle, 'Sıra: Deniz')
}
// suggested rhyme word, fourth king, joker face
out = screen(makeParty({ game: { ...base(), card: cardFor('9', { pick: 2 }) }, meId: 'p3' }))
has(out, 'Kelime', R.RHYME_WORDS[2])
out = screen(makeParty({ game: { ...base(), kings: 4, card: cardFor('K', { kingNo: 4 }) } }))
has(out, 'King’s Cup', 'Dördüncü King', 'Kupayı içtim')
has(screen(makeParty({ game: { ...base(), card: cardFor('JOKER') } })), 'JOKER', 'Şerefe')

// ---- the race
const raceCard = cardFor('7', { by: 'p2' })
const raceGame = { ...base(), turnPlayerId: 'p2', card: raceCard }
const tapRow = (id, p, ms) => ({ id, kind: 'tap', ref: 'c1', player_id: p, data: {}, once_key: `tap:c1:${p}`, created_at: new Date(T0 + ms).toISOString() })
setRoute('missions')
globalThis.__now = T0 + 1200
out = overlay(makeParty({ game: raceGame }))
has(out, 'gm-race', 'Seven is heaven', 'Hazır ol', '>2<', 'disabled=""')
globalThis.__now = T0 + R.RACE_LEAD_MS + 500
out = overlay(makeParty({ game: raceGame }))
has(out, 'BAS', 'En son basan içer')
hasNot(out, 'disabled=""')
// tapped already, not at the table, or too late: no button
hasNot(overlay(makeParty({ game: raceGame, events: [tapRow(1, 'p1', 3400)] })), 'gm-race')
hasNot(overlay(makeParty({ game: raceGame, meId: 'p7' })), 'gm-race')
globalThis.__now = T0 + R.RACE_END_MS + 100
hasNot(overlay(makeParty({ game: raceGame })), 'gm-race')
// the game screen during and after
setRoute('game')
globalThis.__now = T0 + 5000
out = screen(makeParty({ game: raceGame, events: [tapRow(1, 'p1', 3400), tapRow(2, 'p3', 3600)] }))
has(out, 'Seven is heaven', 'Bastın · 2/5')
has(screen(makeParty({ game: raceGame, meId: 'p7', events: [tapRow(1, 'p1', 3400)] })), '1/5 bastı')
const taps = R.collectTaps([tapRow(1, 'p1', 3400), tapRow(2, 'p3', 3650), tapRow(3, 'p2', 4100)], 'c1')
const finished = R.finalizeRace(raceGame, { drawId: 'c1', taps, players: people(), now: T0 + 8900 })
globalThis.__now = T0 + 9500
out = screen(makeParty({ game: finished }))
has(out, 'gm-moment--compact', 'ilk', '+0.25 sn', '+0.70 sn', 'basmadı', 'içer', 'Ali devam edecek')
hasNot(out, 'Devam<', 'undefined', 'NaN')
has(screen(makeParty({ game: finished, meId: 'p2' })), 'Devam<')
globalThis.__now = T0 + 8900 + R.RESULT_HOLD_MS + 500
has(screen(makeParty({ game: finished })), 'Devam<')
hasNot(overlay(makeParty({ game: finished })), 'gm-race')
globalThis.__now = T0

// ---- overlay: nothing to say, the turn pill, drink alerts
setRoute('missions')
clearAlerts()
assert.equal(overlay(makeParty()), '')
assert.equal(overlay(makeParty({ game: base(), meId: 'p2' })), '')
has(overlay(makeParty({ game: base() })), 'Sıra sende', 'gm-turnpill')
has(overlay(makeParty({ game: { ...base(), card: cardFor('2') } })), 'Kartın seni bekliyor')
setRoute('game')
assert.equal(overlay(makeParty({ game: base() })), '')

const drink = (id, p, data, ageMs = 0, onceKey = null) => ({
  id,
  kind: 'drink',
  ref: 'c9',
  player_id: p,
  data,
  once_key: onceKey,
  created_at: new Date(T0 - ageMs).toISOString(),
})
const old = [drink(1, 'p1', { sips: 2, why: '2', by: 'p2' }), drink(2, 'p3', { sips: 1, why: '5', by: null })]
// first look at the log: history, no alerts
scanDrinks(makeParty({ game: base(), events: old }))
assert.equal(overlay(makeParty({ game: base(), meId: 'p3', events: old })), '')
// new ones arrive: mine alert me, other people's and stale ones do not
const next = [
  ...old,
  drink(3, 'p1', { sips: 2, why: '2', by: 'p2' }),
  drink(4, 'p2', { sips: 1, why: '4', by: 'p1' }),
  drink(5, 'p1', { sips: 1, why: 'mate', by: 'p4' }),
  drink(6, 'p1', { sips: 3, why: 'A', by: 'p2' }, 5 * 60 * 1000),
]
scanDrinks(makeParty({ game: base(), events: next }))
out = overlay(makeParty({ game: base(), meId: 'p1', events: next }))
has(out, 'gm-alert', '>3<', 'yudum', 'Ali seni seçti', 'Mate’in Mert içti, sen de', 'Tamam')
hasNot(out, 'Waterfall', 'Yere en son')
// with the game screen open, a card the whole table just watched does not alert; a personal one does
const table = [...next, drink(7, 'p1', { sips: 3, why: 'A', by: 'p2' }), drink(8, 'p1', { sips: 1, why: '6', by: null })]
scanDrinks(makeParty({ game: base(), events: table }), { onGame: true })
has(overlay(makeParty({ game: base(), events: table })), '>3<')
const personal = [...table, drink(9, 'p1', { sips: 1, why: 'rule', by: 'p3', note: 'Sol elle içilir' })]
scanDrinks(makeParty({ game: base(), events: personal }), { onGame: true })
has(overlay(makeParty({ game: base(), events: personal })), '>4<', 'Kuralı bozdun: Sol elle içilir')
// scanning the same log again adds nothing
scanDrinks(makeParty({ game: base(), events: personal }))
has(overlay(makeParty({ game: base(), events: personal })), '>4<')
clearAlerts()
assert.equal(overlay(makeParty({ game: base(), meId: 'p2', events: next })), '')
// every reason has a line
const reasons = ['2', '3', '4', '5', '6', '7', '9', '10', 'A', 'JOKER', 'kingscup', 'mate', 'rule', 'qm', 'whatever']
let n = 100
for (const why of reasons) {
  const more = [...next, drink((n += 1), 'p1', { sips: 1, why, by: 'p2', note: 'Sol elle içilir' })]
  scanDrinks(makeParty({ game: base(), events: more }))
  out = overlay(makeParty({ game: base(), events: more }))
  has(out, 'gm-alert')
  hasNot(out, 'undefined')
  clearAlerts()
}
// being picked as a mate is a toast, not a drink alert
const mated = [...next, { id: 900, kind: 'mate', ref: 'c8', player_id: 'p4', data: { mate: 'p1' }, once_key: 'mate:c8', created_at: new Date(T0).toISOString() }]
scanDrinks(makeParty({ game: base(), events: mated }))
assert.equal(overlay(makeParty({ game: base(), meId: 'p2', events: mated })), '')
// a different guest on the same phone starts clean
scanDrinks(makeParty({ game: base(), meId: 'p2', events: next }))
assert.equal(overlay(makeParty({ game: base(), meId: 'p2', events: next })), '')

// ---- sheets
const noop = () => {}
out = html(<ScoreSheet open onClose={noop} party={makeParty({ events: next })} />, makeParty({ events: next }))
has(out, 'Bu gece', '1. sıradasın', 'Deniz', 'Ali', 'Zeynep')
has(html(<ScoreSheet open onClose={noop} party={makeParty()} />, makeParty()), 'Henüz kimse içmedi')
out = html(<LegendSheet open onClose={noop} />, makeParty())
for (const rank of R.CARD_ORDER) has(out, R.CARDS[rank].title)
out = html(
  <PickSheet open onClose={noop} title="Kim içiyor?" players={people().slice(0, 5)} exclude={['p1']} confirm={(p) => p.name} onPick={noop} />,
  makeParty(),
)
has(out, 'Kim içiyor?', 'Ali', 'Birini seç')
hasNot(out, 'Deniz')

setTimeout(() => process.exit(0), 10) // do not wait for toast timers
console.log(`render ok: ${renders} states rendered, no crash, copy in place`)
