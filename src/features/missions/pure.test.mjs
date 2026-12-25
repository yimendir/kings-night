// node src/features/missions/pure.test.mjs
import assert from 'node:assert/strict'
import {
  PAIR_WORDS, SOLO_POOL, MAX_MISSES, MISS_COOLDOWN_MS,
  makeGroups, pickWords, buildPairRound, pastPairs, usedPairWords, pairKey, pairPoints, pairRef,
  findPairMission, foundEvent, missInfo, pairRank, roundProgress, pairView, guessExclude,
  pickSolo, soloSupply, soloView, autoSatisfied, soloWorth, soloDef,
  pointsByPlayer, leaderboard, myHistory, tileInfo,
} from './pure.js'

// deterministic rng so a failure can be replayed
function seeded(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const ids = (n) => Array.from({ length: n }, (_, i) => `p${i}`)
const people = (n) => ids(n).map((id, i) => ({ id, name: `Kişi ${i}`, emoji: '🎄', team: 'joker' }))
const iso = (min) => new Date(Date.UTC(2026, 11, 25, 20, 0, 0) + min * 60000).toISOString()

// ---------------------------------------------------------------- content
{
  assert.ok(PAIR_WORDS.length >= 60, `words: ${PAIR_WORDS.length}`)
  assert.equal(new Set(PAIR_WORDS).size, PAIR_WORDS.length, 'duplicate word')
  for (const w of PAIR_WORDS) assert.ok(w === w.trim() && w.length >= 2 && w.length <= 16, `word "${w}"`)

  assert.ok(SOLO_POOL.length >= 45, `pool: ${SOLO_POOL.length}`)
  assert.equal(new Set(SOLO_POOL.map((t) => t.id)).size, SOLO_POOL.length, 'duplicate pool id')
  assert.equal(new Set(SOLO_POOL.map((t) => t.title)).size, SOLO_POOL.length, 'duplicate pool title')
  for (const t of SOLO_POOL) {
    assert.ok(['learn', 'do', 'auto'].includes(t.type), t.id)
    assert.ok(t.points >= 10 && t.points <= 30, `${t.id} points`)
    assert.ok(t.title.length <= 78, `${t.id} title too long for the recap once a name is filled in`)
    assert.equal(t.title.includes('{name}'), t.type === 'learn', `${t.id} name slot`)
    if (t.type === 'learn') assert.equal(t.ask, 'answer')
    if (t.type === 'auto') assert.ok(['photo', 'quote', 'draw'].includes(t.auto) && t.min === 0, t.id)
    if (t.ask) assert.ok(['answer', 'who', 'many'].includes(t.ask), t.id)
    if (t.ask === 'many' || t.ask === 'who') assert.ok(t.askLabel, t.id)
  }
  assert.ok(SOLO_POOL.some((t) => t.start && t.type === 'auto'), 'a lone first guest needs a starter')
  for (const type of ['learn', 'do', 'auto']) assert.ok(SOLO_POOL.some((t) => t.type === type))
}

// ---------------------------------------------------------------- pairing
{
  assert.deepEqual(makeGroups([]), [])
  assert.deepEqual(makeGroups(['a']), [])
  for (let n = 2; n <= 16; n += 1) {
    for (let seed = 1; seed <= 200; seed += 1) {
      const groups = makeGroups(ids(n), { rng: seeded(seed * 31 + n) })
      const flat = groups.flat()
      assert.equal(flat.length, n, `n=${n}: everyone exactly once`)
      assert.equal(new Set(flat).size, n, `n=${n}: nobody twice`)
      assert.equal(groups.length, Math.floor(n / 2))
      assert.equal(groups.filter((g) => g.length === 3).length, n % 2, `n=${n}: one trio only when odd`)
      assert.ok(groups.every((g) => g.length === 2 || g.length === 3))

      const plan = buildPairRound({ playerIds: ids(n), round: 3, rng: seeded(seed) })
      assert.equal(plan.missions.length, n)
      assert.equal(new Set(plan.missions.map((m) => m.playerId)).size, n)
      assert.equal(new Set(plan.groups.map((g) => g.word)).size, plan.groups.length, 'one word per group')
      for (const m of plan.missions) {
        assert.equal(m.kind, 'pair')
        assert.equal(m.round, 3)
        assert.equal(m.data.round, 3)
        assert.ok(!m.data.partnerIds.includes(m.playerId), 'paired with themselves')
        assert.ok(m.data.partnerIds.length === 1 || m.data.partnerIds.length === 2)
        assert.ok(!m.title.includes(m.data.word), 'the word must not leak into the title')
        // symmetric: each partner has me, the same word, and nobody else has that word
        for (const other of m.data.partnerIds) {
          const theirs = plan.missions.find((x) => x.playerId === other)
          assert.ok(theirs.data.partnerIds.includes(m.playerId))
          assert.equal(theirs.data.word, m.data.word)
        }
        const sameWord = plan.missions.filter((x) => x.data.word === m.data.word).length
        assert.equal(sameWord, m.data.partnerIds.length + 1)
      }
    }
  }
  // duplicate ids in the input do not create a self pair
  assert.equal(makeGroups(['a', 'a', 'b']).flat().length, 2)
}

// words are not reused until the list runs out, and never twice in one round
{
  const rng = seeded(7)
  let used = []
  const seen = new Set()
  const perRound = 8
  const fullRounds = Math.floor(PAIR_WORDS.length / perRound)
  for (let r = 1; r <= fullRounds; r += 1) {
    const plan = buildPairRound({ playerIds: ids(16), round: r, usedWords: used, rng })
    for (const g of plan.groups) {
      assert.ok(!seen.has(g.word), `"${g.word}" reused in round ${r}`)
      seen.add(g.word)
    }
    used = plan.usedWords
  }
  // the round that runs the list dry uses the leftovers first, then starts over
  const leftovers = PAIR_WORDS.filter((w) => !seen.has(w))
  const dry = buildPairRound({ playerIds: ids(16), round: fullRounds + 1, usedWords: used, rng })
  const dryWords = dry.groups.map((g) => g.word)
  assert.equal(new Set(dryWords).size, perRound)
  for (const w of leftovers) assert.ok(dryWords.includes(w), 'leftover words go first')
  assert.deepEqual([...dry.usedWords].sort(), [...dryWords].sort(), 'memory starts over')
  assert.equal(pickWords(5, PAIR_WORDS, rng).length, 5)
  assert.equal(new Set(pickWords(PAIR_WORDS.length, [], rng)).size, PAIR_WORDS.length)
}

// earlier partners are avoided while that is possible
{
  const rng = seeded(99)
  let missions = []
  for (let r = 1; r <= 5; r += 1) {
    const avoid = pastPairs(missions)
    const plan = buildPairRound({ playerIds: ids(12), round: r, usedWords: usedPairWords(missions), avoid, rng })
    for (const g of plan.groups) {
      assert.ok(!avoid.has(pairKey(g.playerIds[0], g.playerIds[1])), `round ${r} repeats a pair`)
    }
    missions = missions.concat(plan.missions.map((m, i) => ({ ...m, id: `r${r}m${i}`, player_id: m.playerId })))
  }
  assert.equal(new Set(usedPairWords(missions)).size, 30)
  // two guests can only ever meet each other: still pairs them
  const two = makeGroups(['a', 'b'], { avoid: new Set([pairKey('a', 'b')]), rng })
  assert.deepEqual(two.flat().sort(), ['a', 'b'])
}

// ---------------------------------------------------------------- pair state
{
  assert.deepEqual([0, 1, 2, 3, 9].map(pairPoints), [40, 30, 20, 20, 20])
  assert.equal(pairRef(2), 'pair:2')

  const players = people(7) // p0..p6, one trio
  const plan = buildPairRound({ playerIds: players.map((p) => p.id), round: 2, rng: seeded(5) })
  const missions = plan.missions.map((m, i) => ({
    id: `m${i}`, player_id: m.playerId, kind: 'pair', round: 2, title: m.title, data: m.data, status: 'active', points: 0, created_at: iso(0),
  }))
  // an older round and a late duplicate must not confuse the lookup
  missions.push({ id: 'old', player_id: 'p0', kind: 'pair', round: 1, data: { word: 'x', partnerIds: ['p1'], round: 1 }, status: 'expired', points: 0, created_at: iso(-30) })
  const dupOf = missions.find((m) => m.player_id === 'p0' && m.round === 2)
  missions.push({ ...dupOf, id: 'zz-dup', created_at: iso(1) })
  assert.equal(findPairMission(missions, 'p0', 2).id, dupOf.id)
  assert.equal(findPairMission(missions, 'p0', 1).id, 'old')
  assert.equal(findPairMission(missions, 'nobody', 2), null)

  const trio = plan.groups.find((g) => g.playerIds.length === 3)
  const duo = plan.groups.find((g) => g.playerIds.length === 2)
  const [a, b] = duo.playerIds
  const [t1, t2, t3] = trio.playerIds
  const base = { players, missions, docs: { pairs: { data: { round: 2, startedAt: Date.parse(iso(0)) } } }, photos: [], quotes: [] }
  const at = Date.parse(iso(5))

  let events = []
  let view = pairView({ ...base, me: players.find((p) => p.id === a), events }, at)
  assert.equal(view.state, 'active')
  assert.equal(view.word, duo.word)
  assert.deepEqual(view.partnerIds, [b])
  assert.equal(view.trio, false)
  assert.deepEqual(view.miss, { count: 0, left: MAX_MISSES, locked: false, until: 0 })
  assert.equal(pairRank(missions, events, 2, duo.word), 0)
  assert.deepEqual(roundProgress(missions, events, 2), { groups: 3, found: 0 })

  // misses: cooldown from the last one, locked after the third, other rounds/players ignored
  events = [
    { id: 1, kind: 'pair_miss', player_id: a, ref: 'pair:2', data: { guessed: t1, round: 2 }, created_at: iso(1) },
    { id: 2, kind: 'pair_miss', player_id: a, ref: 'pair:1', data: { guessed: t1, round: 1 }, created_at: iso(2) },
    { id: 3, kind: 'pair_miss', player_id: b, ref: 'pair:2', data: { guessed: t1, round: 2 }, created_at: iso(3) },
  ]
  let miss = missInfo(events, a, 2)
  assert.deepEqual(miss, { count: 1, left: 2, locked: false, until: Date.parse(iso(1)) + MISS_COOLDOWN_MS })
  events.push({ id: 4, kind: 'pair_miss', player_id: a, ref: 'pair:2', data: {}, created_at: iso(4) })
  events.push({ id: 5, kind: 'pair_miss', player_id: a, ref: 'pair:2', data: {}, created_at: iso(6) })
  miss = missInfo(events, a, 2)
  assert.deepEqual(miss, { count: 3, left: 0, locked: true, until: 0 })

  // the trio's first two find each other: they are first, the pair after them is second
  events.push({ id: 6, kind: 'pair_found', player_id: t1, ref: 'pair:2', data: { partner: t2, round: 2, points: 40 }, created_at: iso(7) })
  events.push({ id: 7, kind: 'pair_found', player_id: t2, ref: 'pair:2', data: { partner: t1, round: 2, points: 40 }, created_at: iso(7) })
  assert.equal(pairRank(missions, events, 2, duo.word), 1)
  assert.equal(pairRank(missions, events, 2, trio.word), 0, 'my own group does not push me down')
  assert.deepEqual(roundProgress(missions, events, 2), { groups: 3, found: 1 })
  assert.equal(foundEvent(events, t1, 2).data.partner, t2)
  assert.equal(foundEvent(events, t3, 2), null)

  // found via the event even before my mission row says done
  view = pairView({ ...base, me: players.find((p) => p.id === t1), events }, at)
  assert.equal(view.state, 'found')
  assert.equal(view.partnerId, t2)
  assert.equal(view.points, 40)
  assert.equal(view.trio, true)
  // the third one is still looking, and may tap matched people (their partners are among them)
  const meT3 = players.find((p) => p.id === t3)
  const doneMissions = missions.map((m) => ([t1, t2].includes(m.player_id) && m.round === 2 ? { ...m, status: 'done', points: 40 } : m))
  view = pairView({ ...base, missions: doneMissions, me: meT3, events }, at)
  assert.equal(view.state, 'active')
  assert.deepEqual(guessExclude({ ...base, missions: doneMissions, me: meT3 }, view), [t3])
  // a guest in a plain pair does not see matched people, nor guests without a word
  const late = { id: 'late', name: 'Geç Gelen' }
  const meA = players.find((p) => p.id === a)
  view = pairView({ ...base, missions: doneMissions, me: meA, events }, at)
  const hidden = guessExclude({ ...base, players: [...players, late], missions: doneMissions, me: meA }, view)
  assert.deepEqual([...hidden].sort(), [a, t1, t2, 'late'].sort())
  assert.ok(!hidden.includes(b), 'my real partner must stay in the list')

  // no round, dealing, joined late, expired
  assert.equal(pairView({ ...base, docs: {}, me: meA, events }, at).state, 'none')
  assert.equal(pairView({ ...base, me: late, events }, Date.parse(iso(0)) + 3000).state, 'dealing')
  assert.equal(pairView({ ...base, me: late, events }, at).state, 'out')
  assert.equal(pairView({ ...base, me: null, events }, at).state, 'out')
  const expired = missions.map((m) => (m.player_id === a ? { ...m, status: 'expired' } : m))
  assert.equal(pairView({ ...base, missions: expired, me: meA, events: [] }, at).state, 'out')
  // ISO startedAt works too
  assert.equal(pairView({ ...base, docs: { pairs: { data: { round: 2, startedAt: iso(0) } } }, me: late, events }, Date.parse(iso(0)) + 3000).state, 'dealing')
}

// ---------------------------------------------------------------- solo dealing
{
  const players = people(15)
  for (let seed = 1; seed <= 60; seed += 1) {
    const rng = seeded(seed)
    const mine = []
    const seen = new Set()
    let lastType = null
    let sameInRow = 0
    for (let i = 0; i < SOLO_POOL.length; i += 1) {
      const { mission, exhausted, waiting } = pickSolo({ meId: 'p0', players, mine, rng })
      assert.ok(mission && !exhausted && !waiting, `seed ${seed}: ran dry at ${i}`)
      const { poolId, type, worth, targetId } = mission.data
      assert.ok(!seen.has(poolId), `seed ${seed}: ${poolId} repeated`)
      seen.add(poolId)
      assert.equal(mission.kind, 'solo')
      assert.equal(mission.playerId, 'p0')
      assert.equal(mission.points, 0, 'points are only granted on done')
      assert.ok(worth >= 10 && worth <= 30)
      assert.ok(!mission.title.includes('{name}'))
      assert.ok(mission.title.length <= 90)
      if (type === 'learn') {
        assert.ok(targetId && targetId !== 'p0', 'learn target is someone else')
        assert.ok(mission.title.startsWith(players.find((p) => p.id === targetId).name))
      } else {
        assert.equal(targetId, undefined)
      }
      if (i === 0) assert.ok(soloDef({ data: mission.data }).start, 'first mission is a gentle one')
      if (type === lastType) sameInRow += 1
      lastType = type
      mine.push({ id: `s${i}`, player_id: 'p0', kind: 'solo', status: i % 3 ? 'done' : 'skipped', data: mission.data, created_at: iso(i) })
    }
    assert.equal(seen.size, SOLO_POOL.length)
    assert.deepEqual(pickSolo({ meId: 'p0', players, mine, rng }), { mission: null, exhausted: true, waiting: false })
    assert.equal(soloSupply(mine, 14), 'exhausted')
    // mechanics alternate while more than one is left (learn/do run out at different times)
    assert.ok(sameInRow <= 6, `seed ${seed}: ${sameInRow} same-type repeats`)
    // learn targets are spread: 24 questions over 14 people, nobody asked about 3 times
    const perTarget = new Map()
    for (const m of mine) if (m.data.targetId) perTarget.set(m.data.targetId, (perTarget.get(m.data.targetId) || 0) + 1)
    assert.ok(Math.max(...perTarget.values()) <= 2, 'targets not spread')
  }

  // alone at the party: only app-verified missions, then it waits for people
  const solo = [{ id: 'p0', name: 'Tek' }]
  const mine = []
  const rng = seeded(3)
  for (;;) {
    const res = pickSolo({ meId: 'p0', players: solo, mine, rng })
    if (!res.mission) {
      assert.deepEqual(res, { mission: null, exhausted: false, waiting: true })
      break
    }
    assert.equal(res.mission.data.type, 'auto')
    mine.push({ id: `s${mine.length}`, player_id: 'p0', kind: 'solo', status: 'done', data: res.mission.data, created_at: iso(mine.length) })
  }
  assert.equal(mine.length, SOLO_POOL.filter((t) => t.type === 'auto').length)
  assert.equal(soloSupply(mine, 0), 'waiting')
  assert.equal(soloSupply(mine, 14), 'ok')
  // with one other guest nothing that needs three people is dealt
  for (let seed = 1; seed <= 40; seed += 1) {
    const res = pickSolo({ meId: 'p0', players: people(2), mine: [{ data: { poolId: 'a01', type: 'auto' } }], rng: seeded(seed) })
    assert.ok((soloDef({ data: res.mission.data }).min ?? 1) <= 1)
  }
}

// auto missions, solo view, worth
{
  const mission = { id: 's1', player_id: 'p0', kind: 'solo', status: 'active', created_at: iso(10), data: { poolId: 'a01', type: 'auto', auto: 'photo', worth: 15 } }
  const ctx = { meId: 'p0', photos: [], quotes: [], events: [] }
  assert.equal(autoSatisfied(mission, ctx), false)
  assert.equal(autoSatisfied(mission, { ...ctx, photos: [{ player_id: 'p0', created_at: iso(9) }] }), false, 'older photo')
  assert.equal(autoSatisfied(mission, { ...ctx, photos: [{ player_id: 'p1', created_at: iso(11) }] }), false, "someone else's photo")
  assert.equal(autoSatisfied(mission, { ...ctx, photos: [{ player_id: 'p0', created_at: iso(11) }] }), true)
  const quote = { ...mission, data: { ...mission.data, auto: 'quote' } }
  assert.equal(autoSatisfied(quote, { ...ctx, photos: [{ player_id: 'p0', created_at: iso(11) }] }), false)
  assert.equal(autoSatisfied(quote, { ...ctx, quotes: [{ player_id: 'p0', created_at: iso(11) }] }), true)
  const draw = { ...mission, data: { ...mission.data, auto: 'draw' } }
  assert.equal(autoSatisfied(draw, { ...ctx, events: [{ kind: 'drink', player_id: 'p0', created_at: iso(11) }] }), false)
  assert.equal(autoSatisfied(draw, { ...ctx, events: [{ kind: 'draw', player_id: 'p0', created_at: iso(11) }] }), true)
  assert.equal(autoSatisfied({ ...mission, data: { poolId: 'd05', type: 'do' } }, ctx), false)

  assert.equal(soloWorth(mission), 15)
  assert.equal(soloWorth({ data: { poolId: 'd07' } }), 25)
  assert.equal(soloWorth({ data: {} }), 10)

  const missions = [
    { ...mission, id: 's2', created_at: iso(12) },
    mission,
    { ...mission, id: 's0', status: 'done', points: 15, created_at: iso(1) },
    { ...mission, id: 'x', player_id: 'p1' },
  ]
  const view = soloView({ me: { id: 'p0' }, players: people(5), missions })
  assert.equal(view.current.id, 's1', 'the oldest active one is shown')
  assert.deepEqual(view.extra.map((m) => m.id), ['s2'])
  assert.equal(view.mine.length, 3)
  assert.equal(soloView({ me: null, players: [], missions }).current, null)
}

// ---------------------------------------------------------------- points
{
  const players = people(4)
  const missions = [
    { id: 1, player_id: 'p0', kind: 'solo', status: 'done', points: 15, created_at: iso(1), done_at: iso(5) },
    { id: 2, player_id: 'p0', kind: 'pair', status: 'done', points: 40, created_at: iso(2), done_at: iso(9) },
    { id: 3, player_id: 'p0', kind: 'solo', status: 'active', points: 0, created_at: iso(3) },
    { id: 4, player_id: 'p0', kind: 'solo', status: 'skipped', points: 25, created_at: iso(4) },
    { id: 5, player_id: 'p1', kind: 'solo', status: 'done', points: 55, created_at: iso(1) },
    { id: 6, player_id: 'p2', kind: 'solo', status: 'done', points: 30, created_at: iso(1) },
    { id: 7, player_id: 'p2', kind: 'solo', status: 'done', points: 25, created_at: iso(2) },
    { id: 8, player_id: 'gone', kind: 'solo', status: 'done', points: 99, created_at: iso(2) },
    null,
  ]
  const pts = pointsByPlayer(missions)
  assert.equal(pts.get('p0'), 55)
  assert.equal(pts.get('p3'), undefined)
  const board = leaderboard(players, missions)
  assert.deepEqual(board.map((r) => [r.player.id, r.points, r.place]), [['p0', 55, 1], ['p2', 55, 1], ['p1', 55, 1], ['p3', 0, 4]])
  assert.deepEqual(myHistory(missions, 'p0').map((m) => m.id), [2, 1])
  assert.deepEqual(leaderboard([], missions), [])

  // tile
  const now = Date.parse(iso(20))
  assert.deepEqual(tileInfo({ me: null }, now), {})
  const pairMission = { id: 'pm', player_id: 'p0', kind: 'pair', round: 1, status: 'active', points: 0, created_at: iso(19), data: { word: 'kızak', partnerIds: ['p1'], round: 1 } }
  const party = { me: players[0], players, missions: [...missions.filter(Boolean), pairMission], events: [], docs: { pairs: { data: { round: 1, startedAt: Date.parse(iso(19)) } } } }
  assert.deepEqual(tileInfo(party, now), { badge: '55 puan', subtitle: 'Eşini bul · aktif', highlight: true })
  assert.deepEqual(tileInfo(party, now + 10 * 60000), { badge: '55 puan', subtitle: 'Eşini bul · aktif' })
  assert.deepEqual(tileInfo({ ...party, docs: {} }, now), { badge: '55 puan', subtitle: '1 görev seni bekliyor' })
  const allUsed = SOLO_POOL.map((t, i) => ({ id: `u${i}`, player_id: 'p3', kind: 'solo', status: 'skipped', points: 0, created_at: iso(i), data: { poolId: t.id, type: t.type } }))
  assert.deepEqual(tileInfo({ ...party, me: players[3], missions: allUsed, docs: {} }, now), { subtitle: 'Hepsi tamam' })
  assert.deepEqual(tileInfo({ ...party, me: players[3], missions: [], docs: {} }, now), { subtitle: 'Gizli görevlerin burada' })
}

console.log(`ok · ${PAIR_WORDS.length} kelime · ${SOLO_POOL.length} görev (${['learn', 'do', 'auto'].map((t) => `${t} ${SOLO_POOL.filter((x) => x.type === t).length}`).join(', ')})`)
