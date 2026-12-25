// Quick sanity checks for stats.js:  node src/features/wrapped/stats.test.mjs
import assert from 'node:assert/strict'
import { computeStats, buildSlides, clip, fmt, fmtDuration, UNKNOWN_NAME } from './stats.js'

let eventId = 0
const T0 = Date.parse('2026-12-25T19:00:00Z')
const at = (min) => new Date(T0 + min * 60000).toISOString()
const ev = (kind, player_id, data = {}, min = 0, ref = null) => ({
  id: (eventId += 1), kind, player_id, ref, data, once_key: null, created_at: at(min),
})
const player = (id, name, extra = {}) => ({
  id, name, team: 'joker', emoji: '🎅', seat: 0, in_game: true, removed: false, created_at: at(0), ...extra,
})
const byId = (players) => Object.fromEntries(players.map((p) => [p.id, p]))
const types = (slides) => slides.map((s) => s.type)

function checkSlides(slides) {
  assert.ok(slides.length >= 2, 'at least opener + closer')
  assert.equal(slides[0].type, 'opener')
  assert.equal(slides.at(-1).type, 'closer')
  assert.equal(new Set(slides.map((s) => s.key)).size, slides.length, 'unique keys')
  for (let i = 1; i < slides.length; i += 1) {
    if (slides[i].tone === 'ink') continue
    assert.notEqual(slides[i].tone, slides[i - 1].tone, `tone repeats at ${i} (${slides[i].type})`)
  }
  JSON.stringify(slides) // plain data only
}

// ---------------------------------------------------------------- helpers
assert.equal(clip('  a \n b  ', 10), 'a b')
assert.equal(clip('x'.repeat(50), 10).length, 10)
assert.equal(clip(null), '')
assert.equal(fmt(1234), '1.234')
assert.equal(fmt('nope'), '0')
assert.equal(fmtDuration(134000), '2 dk 14 sn')
assert.equal(fmtDuration(42000), '42 sn')

// ---------------------------------------------------------------- 1. empty party
for (const input of [undefined, null, {}, { players: null, events: 'x', missions: 3, photos: {}, quotes: undefined }]) {
  const stats = computeStats(input)
  const slides = buildSlides(stats)
  assert.deepEqual(types(slides), ['opener', 'closer'])
  assert.equal(stats.party.name, 'Kings Night')
  assert.equal(stats.personal, null)
  assert.deepEqual(slides[0].headline, [])
  checkSlides(slides)
}
assert.deepEqual(types(buildSlides(undefined)), ['opener', 'closer'])

// people joined but nothing happened: awards for everyone, no zero slides
{
  const players = [player('a', 'Ada'), player('b', 'Bora'), player('c', 'Cem')]
  const stats = computeStats({ players, playersById: byId(players), party: { name: 'Yılbaşı', created_at: at(0) }, me: players[0] })
  const slides = buildSlides(stats)
  assert.deepEqual(types(slides), ['opener', 'awards', 'personal', 'closer'])
  assert.equal(stats.awards.length, 3)
  assert.equal(new Set(stats.awards.map((a) => a.title)).size, 3, 'warm titles are not repeated')
  assert.ok(stats.awards.every((a) => a.tier === 'warm' && a.title && a.reason))
  assert.equal(stats.party.date, `${new Date(T0).getDate()} Aralık 2026`)
  assert.deepEqual(slides[0].headline, [{ value: 3, label: 'kişi' }])
  checkSlides(slides)
}

// ---------------------------------------------------------------- 2. tiny party
{
  const players = [player('a', 'Ada'), player('b', 'Bora')]
  const events = [
    ev('draw', 'a', { rank: '2', suit: 'H', n: 1 }, 1, 'd1'),
    ev('pick', 'a', { target: 'b', rank: '2' }, 1, 'd1'),
    ev('drink', 'b', { sips: 2, why: '2', by: 'a' }, 1, 'd1'),
    ev('draw', 'b', { rank: '7', suit: 'S', n: 2 }, 2, 'd2'),
    ev('drink', 'a', { sips: 1, why: '7', by: null }, 2, 'd2'),
  ]
  const stats = computeStats({ players, playersById: byId(players), events, me: null })
  const slides = buildSlides(stats)
  assert.equal(stats.totals.cards, 2)
  assert.equal(stats.totals.sips, 3)
  assert.equal(stats.sips[0].person.name, 'Bora')
  // one or two picks are not a pattern: the slide needs at least three
  assert.equal(stats.targeted.top, null)
  assert.equal(stats.targeted.picker, null)
  assert.equal(stats.seven[0].person.name, 'Ada')
  assert.deepEqual(types(slides), ['opener', 'numbers', 'sips', 'seven', 'awards', 'closer'])
  assert.equal(stats.awards.find((a) => a.playerId === 'b').title, 'Şelale')
  assert.ok(!types(slides).includes('personal'), 'no personal slide without me')
  checkSlides(slides)
}

// ---------------------------------------------------------------- 3. busy party
{
  const names = ['Ada', 'Bora', 'Cem', 'Deniz', 'Ece', 'Fırat', 'Gül', 'Hakan', 'Irmak', 'Jale', 'Kaan', 'Lale', 'Mert', 'Nil', 'Ozan']
  const players = names.map((n, i) => player(`p${i}`, n, { emoji: ['🎅', '🦌', '⛄', '🎁'][i % 4] }))
  const removed = player('gone', 'Giden', { removed: true })
  const playersById = byId([...players, removed])
  const events = []
  // 90 draws round the table, with sips
  for (let n = 1; n <= 90; n += 1) {
    const p = players[n % 12]
    events.push(ev('draw', p.id, { rank: 'A', suit: 'S', n }, n, `d${n}`))
    events.push(ev('drink', players[(n * 7) % 15].id, { sips: (n % 3) + 1, why: 'A', by: null }, n, `d${n}`))
  }
  events.push(ev('draw', 'p1', { rank: 'A', suit: 'S', n: 90 }, 90, 'd90')) // duplicate ref: ignored
  for (let i = 0; i < 20; i += 1) events.push(ev('drink', 'p3', { sips: 3, why: 'waterfall' }, 100 + i))
  for (let i = 0; i < 6; i += 1) events.push(ev('pick', 'p4', { target: 'p5', rank: '2' }, 120 + i))
  events.push(ev('pick', 'p6', { target: 'ghost', rank: '2' }, 130))
  events.push(ev('pick', 'p6', {}, 130)) // no target
  for (let i = 0; i < 3; i += 1) events.push(ev('drink', 'p7', { sips: 1, why: '7' }, 140 + i))
  events.push(ev('drink', 'p8', { sips: 1, why: 7 }, 141)) // numeric why still counts
  events.push(ev('kingscup', 'p9', {}, 150))
  events.push(ev('rule', 'p10', { text: 'İsim söyleyen içer' }, 151))
  events.push(ev('rule', 'p10', { text: 'İsim söyleyen içer' }, 152)) // duplicate
  events.push(ev('rule', 'p10', { text: '  ' }, 152)) // empty
  events.push(ev('rule', 'p11', { text: `Çok uzun kural ${'la '.repeat(200)}` }, 153))
  events.push(ev('rule', 'gone', { text: 'Sol elle içilir' }, 154)) // removed player still resolves
  events.push(ev('mate', 'p0', { mate: 'p1' }, 155))
  events.push(ev('mate', 'p1', { mate: 'p0' }, 156)) // same pair, other direction
  events.push(ev('mate', 'p2', { mate: 'p2' }, 157)) // self: ignored
  events.push(ev('mate', 'p2', {}, 157)) // no mate: ignored
  events.push(ev('mate', 'p12', { mate: 'nobody' }, 158)) // unknown id -> "Biri"
  events.push(ev('qm', 'p13', {}, 159))
  events.push(ev('tap', 'p13', {}, 159))
  // pair round 1 dealt at minute 200
  events.push(ev('pair_found', 'p0', { partner: 'p5', round: 1, points: 3 }, 205, 'pair:1'))
  events.push(ev('pair_found', 'p5', { partner: 'p0', round: 1, points: 3 }, 205.1, 'pair:1'))
  events.push(ev('pair_found', 'p2', { partner: 'p3', round: 1, points: 3 }, 202, 'pair:1'))
  events.push(ev('pair_found', 'p3', { partner: 'p2', round: 1, points: 3 }, 202.2, 'pair:1'))
  events.push(ev('pair_found', 'p6', { partner: 'p7' }, 230, 'pair:2')) // round only in ref, no clock
  events.push(ev('pair_miss', 'p6', { guessed: 'p8', round: 2 }, 229, 'pair:2'))
  // garbage that must be ignored
  events.push(null, 'x', { kind: 'mystery', data: null }, { kind: 'drink' }, { kind: 'drink', player_id: 'p1', data: { sips: 'çok' } })
  events.push({ kind: 'drink', player_id: 'p1', data: { sips: -5 } }, { kind: 'pick', data: 'bad', created_at: 'not a date' })

  const missions = []
  let mid = 0
  const mission = (player_id, kind, status, points, extra = {}) => ({
    id: `m${(mid += 1)}`, player_id, kind, round: 0, title: `Görev ${mid}`, detail: null, data: {}, status, points,
    created_at: at(10), done_at: status === 'done' ? at(60 + mid) : null, ...extra,
  })
  missions.push(mission('p14', 'dare', 'done', 5), mission('p14', 'dare', 'done', 5), mission('p14', 'dare', 'active', 5))
  missions.push(mission('p13', 'dare', 'done', 3), mission('p12', 'dare', 'done', 2), mission('p11', 'dare', 'skipped', 9))
  missions.push(mission('p12', 'learn', 'done', 2, { title: "Ece'nin en sevdiği film ne?", data: { answer: 'Yüzüklerin Efendisi' } }))
  missions.push(mission('p13', 'learn', 'done', 2, { title: 'Kaan nerede doğmuş?', data: { answer: '   ' } })) // blank answer
  missions.push(mission('p10', 'learn', 'done', 2, { title: 'Ozan kaç dil biliyor?', data: { answer: 3 } }))
  missions.push(mission('p9', 'learn', 'active', 2, { data: { answer: 'bitmedi' } })) // not done
  missions.push(mission('p0', 'pair', 'done', 3, { round: 1, created_at: at(200) }), mission('p5', 'pair', 'done', 3, { round: 1, created_at: at(200) }))
  missions.push({ id: 'broken' }, null)

  const quotes = []
  for (let i = 0; i < 14; i += 1) {
    quotes.unshift({
      id: `q${i}`, player_id: `p${i % 3}`, created_at: at(30 + i),
      text: i === 4 ? 'x'.repeat(400) : `Bu gecenin ${i}. efsane cümlesi burada duruyor`,
      said_by: i % 2 ? names[i % 5] : null,
    })
  }
  quotes.push({ id: 'dup', player_id: 'p0', text: 'Bu gecenin 0. efsane cümlesi burada duruyor', said_by: null })
  quotes.push({ id: 'empty', player_id: 'p0', text: '   ' }, null)

  const photos = []
  for (let i = 0; i < 23; i += 1) {
    photos.unshift({ id: `ph${i}`, player_id: `p${i % 4 === 0 ? 2 : 6}`, path: `CODE/ph${i}.jpg`, w: i % 2 ? 1600 : 900, h: 1200, caption: null, created_at: at(i) })
  }
  photos.push({ id: 'nopath', player_id: 'p2' })

  const me = players[5]
  const stats = computeStats({
    players, playersById, events, missions, photos, quotes, me,
    party: { name: 'Kings Night 2026', created_at: at(0) },
    docs: { pairs: { version: 2, data: { round: 2, startedAt: 'garbage' } } },
  })
  const slides = buildSlides(stats)
  checkSlides(slides)

  assert.equal(stats.totals.people, 15)
  assert.equal(stats.totals.cards, 90, 'duplicate draw ref ignored')
  assert.equal(stats.sips[0].person.name, 'Deniz', 'p3 drank the most')
  assert.ok(stats.sips.every((s, i, a) => i === 0 || a[i - 1].value >= s.value))
  assert.equal(stats.targeted.top.person.name, 'Fırat')
  assert.equal(stats.targeted.top.value, 6)
  assert.equal(stats.targeted.picker.person.name, 'Ece')
  assert.equal(stats.kingscup[0].person.name, 'Jale')
  assert.equal(stats.seven[0].person.name, 'Hakan')
  assert.equal(stats.seven[0].value, 3)
  assert.equal(stats.seven[1].person.name, 'Irmak')
  assert.equal(stats.rules.length, 3)
  assert.ok(stats.rules[1].text.length <= 140)
  assert.equal(stats.rules[2].person.name, 'Giden', 'removed players resolve through playersById')
  assert.equal(stats.mates.length, 2)
  assert.equal(stats.mates[0].count, 2)
  assert.equal(stats.mates[1].b.name, UNKNOWN_NAME)
  assert.equal(stats.mates[1].b.known, false)
  assert.equal(stats.totals.missions, 9)
  assert.equal(stats.missionTop[0].person.name, 'Ozan')
  assert.equal(stats.missionTop[0].points, 10)
  assert.equal(stats.totals.pairs, 3, 'each pair counted once')
  assert.equal(stats.pairs.fastest.a.name, 'Cem')
  assert.equal(stats.pairs.fastest.elapsedMs, 2 * 60000)
  assert.equal(stats.pairs.list[0].fastest, true)
  assert.equal(stats.pairs.list.at(-1).elapsedMs, null)
  assert.deepEqual(stats.learned.map((l) => l.answer).sort(), ['3', 'Yüzüklerin Efendisi'])
  assert.equal(stats.quotes.total, 14)
  assert.equal(stats.quotes.featured.length, 8)
  assert.ok(stats.quotes.all.every((q) => Array.from(q.text).length <= 280))
  assert.ok(new Set(stats.quotes.featured.map((q) => q.saidBy || q.playerId)).size >= 4, 'featured quotes are spread')
  assert.equal(stats.photos.total, 23)
  assert.equal(stats.photos.collages.length, 2)
  assert.ok(stats.photos.collages.every((c) => c.length >= 1 && c.length <= 6))

  // awards: exactly one per guest, all filled in
  assert.equal(stats.awards.length, 15)
  assert.equal(new Set(stats.awards.map((a) => a.playerId)).size, 15)
  assert.ok(stats.awards.every((a) => a.title && a.icon && a.reason && a.person.known))
  const title = (id) => stats.awards.find((a) => a.playerId === id).title
  assert.equal(title('p3'), 'Şelale')
  assert.equal(title('p6'), 'Gecenin Paparazzisi')
  assert.equal(title('p10'), 'Kural Koyucu')
  assert.equal(title('p2'), 'Dedektif')
  assert.equal(title('p14'), 'Görev Ustası')
  assert.equal(title('p9'), 'Kupanın Sahibi')
  assert.equal(title('p5'), 'Mıknatıs')
  assert.equal(title('p7'), 'Zen Ustası')

  // personal
  assert.equal(stats.personal.person.name, 'Fırat')
  assert.equal(stats.personal.award.title, 'Mıknatıs')
  assert.deepEqual(stats.personal.partners, ['Ada'])
  assert.equal(stats.personal.missions, 1)
  assert.ok(stats.personal.sips > 0 && stats.personal.cards > 0)

  const kinds = types(slides)
  for (const type of ['opener', 'numbers', 'sips', 'targeted', 'kingscup', 'seven', 'rules', 'mates', 'missions', 'pairs', 'learned', 'quote', 'quotes-all', 'photos', 'awards', 'personal', 'closer']) {
    assert.ok(kinds.includes(type), `missing slide ${type}`)
  }
  assert.equal(kinds.filter((k) => k === 'quote').length, 8)
  assert.equal(kinds.filter((k) => k === 'photos').length, 2)
  assert.ok(slides.find((s) => s.type === 'photos').images.every((p) => typeof p === 'string'))
  assert.equal(slides.find((s) => s.type === 'awards').sticky, true)
  assert.equal(slides.at(-1).auto, false)
  assert.ok(slides.every((s) => s.ms >= 6000))

  console.log(`busy party: ${slides.length} slides`)
  console.log(kinds.map((k, i) => `${k}:${slides[i].tone}`).join(' '))
  console.log(stats.awards.map((a) => `${a.person.name} → ${a.icon} ${a.title} (${a.reason})`).join('\n'))
}

// me that is not in the player list (e.g. removed mid-party) must not crash
{
  const players = [player('a', 'Ada')]
  const stats = computeStats({ players, playersById: byId(players), me: { id: 'zzz', name: 'Hayalet' } })
  assert.ok(stats.personal.award.title)
  assert.equal(stats.personal.person.name, UNKNOWN_NAME)
  checkSlides(buildSlides(stats))
}

console.log('stats.js: all checks passed')
