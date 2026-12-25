import { renderToStaticMarkup } from 'react-dom/server'
import { __set } from '../../../lib/store.js'
import Screen, { Overlay, tile } from '../index.jsx'
import { buildPairRound, leaderboard, pairView, pickSolo, SOLO_POOL } from '../pure.js'
import { GuessSheet, MissSheet } from '../Pair.jsx'
import { DoneSheet } from '../Solo.jsx'
import { BoardSheet } from '../Board.jsx'

const T0 = Date.UTC(2026, 11, 25, 20, 0, 0)
const iso = (s) => new Date(T0 + s * 1000).toISOString()
const names = ['Deniz', 'Ece', 'Kaan', 'Ozan', 'Selin', 'Mert', 'Zeynep', 'Can', 'İpek', 'Barış', 'Aslı', 'Emre', 'Maximilian-Alexander', 'Su', 'Yiğit']
const players = names.map((name, i) => ({ id: 'p' + i, name, team: ['guys', 'chicks', 'joker'][i % 3], emoji: '🎄', removed: false, created_at: iso(i) }))
const playersById = Object.fromEntries(players.map((p) => [p.id, p]))
let seq = 0
const rng = (() => { let s = 42; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) })()

function party(over = {}) {
  return { ready: true, status: 'ready', code: 'abc', party: { code: 'abc', name: 'Kings Night' }, me: players[0], players, gamePlayers: [], playersById, docs: {}, events: [], missions: [], photos: [], quotes: [], isHost: false, online: [], now: T0 + 600000, ...over }
}
function soloRow(meId, mine, status = 'active', extra = {}) {
  const { mission } = pickSolo({ meId, players, mine, rng })
  return { id: 's' + (seq += 1), player_id: meId, kind: 'solo', round: 0, title: mission.title, detail: mission.detail, data: { ...mission.data, ...extra }, status, points: status === 'done' ? mission.data.worth : 0, created_at: iso(seq), done_at: status === 'done' ? iso(seq + 30) : null }
}
function pairRows(round, n = 15) {
  const plan = buildPairRound({ playerIds: players.slice(0, n).map((p) => p.id), round, rng })
  return plan.missions.map((m) => ({ id: 'pm' + (seq += 1), player_id: m.playerId, kind: 'pair', round, title: m.title, detail: m.detail, data: m.data, status: 'active', points: 0, created_at: iso(500), done_at: null }))
}
const text = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
function show(label, p, { route = 'missions' } = {}) {
  globalThis.__route = route
  __set(p)
  const html = renderToStaticMarkup(<Screen />)
  const over = renderToStaticMarkup(<Overlay />)
  console.log('\n=== ' + label)
  console.log(text(html))
  console.log('tile:', JSON.stringify(tile(p)), '| overlay:', over ? text(over) : '(nothing)')
  return html
}

// history for p0
const mine = []
for (let i = 0; i < 7; i += 1) mine.push(soloRow('p0', mine, i === 3 ? 'skipped' : 'done', i === 1 ? { answer: 'Lizbon, geçen ay' } : i === 2 ? { with: ['p1', 'p4'] } : {}))
const active = soloRow('p0', mine)
const round1 = pairRows(1)
const startedAt = T0 + 500000
const docs = { pairs: { version: 1, data: { round: 1, startedAt } } }
const myPair = round1.find((m) => m.player_id === 'p0')
const partner = myPair.data.partnerIds[0]
const trioRow = round1.find((m) => m.data.partnerIds.length === 2)

show('loading', party({ ready: false, status: 'loading', me: null }))
show('not joined', party({ me: null }))
show('guest · no round yet · first mission arriving', party())
show('host · no round yet · has mission', party({ isHost: true, missions: [active] }))
show('alone at the party · waiting for guests', party({ players: [players[0]], missions: SOLO_POOL.filter((t) => t.type === 'auto').map((t, i) => ({ id: 'a' + i, player_id: 'p0', kind: 'solo', status: 'skipped', points: 0, created_at: iso(i), data: { poolId: t.id, type: 'auto' } })) }))
show('round dealing', party({ docs: { pairs: { data: { round: 1, startedAt: T0 + 598000 } } }, missions: [active] }))
show('joined mid-round', party({ docs, missions: [...round1.filter((m) => m.player_id !== 'p0'), active] }))
show('active pair · fresh', party({ docs, missions: [...mine, active, ...round1] }))
const missEv = (id, s) => ({ id, kind: 'pair_miss', player_id: 'p0', ref: 'pair:1', data: { guessed: 'p9', round: 1 }, created_at: iso(s) })
show('active pair · 1 miss, cooling down', party({ docs, missions: [...mine, active, ...round1], events: [missEv(1, 560)] }))
show('active pair · locked after 3', party({ docs, isHost: true, missions: [...mine, active, ...round1], events: [missEv(1, 100), missEv(2, 300), missEv(3, 560)] }))
show('active pair · trio member', party({ me: playersById[trioRow.player_id], docs, missions: [...round1] }))
show('active pair · partner left the party', party({ docs, missions: [active, ...round1], players: players.filter((p) => p.id !== partner) }))
const foundEvents = [
  { id: 10, kind: 'pair_found', player_id: 'p0', ref: 'pair:1', data: { partner, round: 1, points: 40 }, created_at: iso(580) },
  { id: 11, kind: 'pair_found', player_id: partner, ref: 'pair:1', data: { partner: 'p0', round: 1, points: 40 }, created_at: iso(580) },
]
const doneRound = round1.map((m) => (['p0', partner].includes(m.player_id) ? { ...m, status: 'done', points: 40, done_at: iso(581) } : m))
show('found · gold', party({ docs, missions: [...mine, active, ...doneRound], events: foundEvents }))
show('found via event only (row not updated yet) · on home', party({ docs, missions: [...mine, active, ...round1], events: foundEvents }), { route: 'home' })
const all = SOLO_POOL.map((t, i) => ({ id: 'u' + i, player_id: 'p0', kind: 'solo', status: i % 2 ? 'done' : 'skipped', points: i % 2 ? t.points : 0, title: t.title.replace('{name}', 'Ece'), created_at: iso(i), done_at: iso(i + 5), data: { poolId: t.id, type: t.type } }))
show('pool exhausted', party({ missions: all }))
for (const kind of ['photo', 'quote', 'draw']) {
  const t = SOLO_POOL.find((x) => x.auto === kind)
  show('auto mission · ' + kind, party({ missions: [{ id: 'au', player_id: 'p0', kind: 'solo', status: 'active', points: 0, title: t.title, created_at: iso(1), data: { poolId: t.id, type: 'auto', auto: kind, worth: t.points } }] }))
}
const learn = SOLO_POOL.find((x) => x.type === 'learn')
show('learn target left', party({ players: players.filter((p) => p.id !== 'p5'), missions: [{ id: 'le', player_id: 'p0', kind: 'solo', status: 'active', points: 0, title: learn.title.replace('{name}', 'Mert'), created_at: iso(1), data: { poolId: learn.id, type: 'learn', worth: 15, targetId: 'p5' } }] }))
show('unknown mission row from another build', party({ missions: [{ id: 'zz', player_id: 'p0', kind: 'solo', status: 'active', points: 0, title: 'Bilinmeyen görev', created_at: iso(1), data: null }, { id: 'zy', player_id: 'p0', kind: 'solo', status: 'done', points: 7, title: 'Eski görev', created_at: iso(0), data: null }, { id: 'zx', player_id: 'p0', kind: 'pair', round: 3, status: 'done', points: 20, title: 'Eşini bul', created_at: iso(0), data: null }] }))
// ---- sheets (portals are rendered in place here)
globalThis.document = { body: null }
function sheet(label, node) {
  console.log('\n=== sheet · ' + label)
  console.log(text(renderToStaticMarkup(node)))
}
{
  const p = party({ docs, missions: [...mine, active, ...doneRound], events: [missEv(1, 560)] })
  __set(p)
  const meThird = playersById[trioRow.player_id]
  const duoMe = playersById[round1.find((m) => m.data.partnerIds.length === 1 && !['p0', partner].includes(m.player_id)).player_id]
  for (const me of [duoMe, meThird]) {
    const q = { ...p, me, events: [] }
    const view = pairView(q, q.now)
    sheet(`guess as ${me.name} (${view.trio ? 'trio' : 'pair'}; ${names[0]} and ${playersById[partner].name} are matched)`, <GuessSheet party={q} pair={view} onClose={() => {}} onResult={() => {}} />)
  }
  sheet('miss, 2 left', <MissSheet open result={{ result: 'miss', left: 2 }} onClose={() => {}} />)
  sheet('miss, none left', <MissSheet open result={{ result: 'miss', left: 0 }} onClose={() => {}} />)
  for (const id of ['l01', 'd01', 'd02', 'd06']) {
    const t = SOLO_POOL.find((x) => x.id === id)
    const m = { id: 'q' + id, player_id: 'p0', kind: 'solo', status: 'active', points: 0, title: t.title.replace('{name}', 'Ece'), created_at: iso(1), data: { poolId: id, type: t.type, worth: t.points } }
    sheet('done ' + id, <DoneSheet mission={m} players={players.slice(0, 5)} meId="p0" onClose={() => {}} onDone={() => {}} />)
  }
  sheet('board', <BoardSheet open rows={leaderboard(players, [...mine, ...doneRound])} meId="p0" onClose={() => {}} />)
  sheet('board, nobody scored', <BoardSheet open rows={leaderboard(players.slice(0, 3), [])} meId="p0" onClose={() => {}} />)
}
console.log('\nrendered without throwing')
