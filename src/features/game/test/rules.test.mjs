// Plays whole decks with people joining and leaving and checks the invariants of the rules.
//   node src/features/game/test/rules.test.mjs
import assert from 'node:assert/strict'
import * as R from '../rules.js'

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

// ---- deck
{
  const deck = R.makeDeck()
  assert.equal(deck.length, 54)
  assert.equal(new Set(deck).size, 54)
  assert.equal(deck.filter((c) => R.parseCard(c).rank === 'JOKER').length, 2)
  assert.equal(deck.filter((c) => R.parseCard(c).rank === 'K').length, 4)
  assert.deepEqual(R.parseCard('10H'), { rank: '10', suit: 'H' })
  assert.deepEqual(R.parseCard('AS'), { rank: 'A', suit: 'S' })
  assert.deepEqual(R.parseCard('JOKER2'), { rank: 'JOKER', suit: null })
  const sh = R.shuffle(deck, seeded(1))
  assert.equal(new Set(sh).size, 54)
  assert.notDeepEqual(sh, deck)
  for (const rank of R.CARD_ORDER) assert.ok(R.CARDS[rank]?.title && R.CARDS[rank]?.desc, `card ${rank}`)
  assert.ok(R.CATEGORIES.length >= 40)
  assert.equal(new Set(R.CATEGORIES).size, R.CATEGORIES.length)
  assert.equal(new Set(R.RHYME_WORDS).size, R.RHYME_WORDS.length)
  for (const idea of R.RULE_IDEAS) assert.ok(idea.length <= R.RULE_MAX)
}

// ---- turn order
{
  const P = (id, seat, in_game = true, removed = false) => ({ id, seat, in_game, removed, team: 'guys' })
  const ps = [P('c', 3), P('a', 1), P('b', 2, false), P('d', 4, true, true), P('e', 5)]
  assert.deepEqual(R.seatOrder(ps).map((p) => p.id), ['a', 'c', 'e'])
  assert.equal(R.nextTurn('a', ps), 'c') // skips b (on a break)
  assert.equal(R.nextTurn('c', ps), 'e') // skips d (removed)
  assert.equal(R.nextTurn('e', ps), 'a') // wraps
  assert.equal(R.nextTurn('b', ps), 'c') // current is away: continue from their seat
  assert.equal(R.nextTurn('d', ps), 'e')
  assert.equal(R.nextTurn('zzz', ps), 'a') // unknown: first seat
  assert.equal(R.nextTurn(null, ps), 'a')
  assert.equal(R.nextTurn('a', [P('a', 1)]), 'a') // alone
  assert.equal(R.nextTurn('a', [P('a', 1, false)]), null)
  assert.equal(R.nextTurn('a', []), null)
}

// ---- mates never loop
{
  const mates = [
    ['a', 'b'],
    ['b', 'c'],
    ['c', 'a'],
    ['d', 'e'],
  ]
  let out = R.expandMates([{ p: 'a', sips: 2, why: '2', by: 'x' }], mates)
  assert.deepEqual(
    out.map((d) => [d.p, d.sips, d.why, d.by]),
    [
      ['a', 2, '2', 'x'],
      ['b', 2, 'mate', 'a'],
      ['c', 2, 'mate', 'a'],
    ],
  )
  // a chain: a-b, b-c. a drinks -> only b follows.
  out = R.expandMates([{ p: 'a', sips: 1, why: '4', by: null }], [['a', 'b'], ['b', 'c']])
  assert.deepEqual(out.map((d) => d.p), ['a', 'b'])
  // both mates already drink: nothing extra
  out = R.expandMates(
    [
      { p: 'd', sips: 1, why: '5', by: null },
      { p: 'e', sips: 1, why: '5', by: null },
    ],
    mates,
  )
  assert.equal(out.length, 2)
  // a mate on a break is left alone
  out = R.expandMates([{ p: 'd', sips: 1, why: '5', by: null }], mates, new Set(['d']))
  assert.equal(out.length, 1)
  // one mate of two drinkers: a single mate drink
  out = R.expandMates(
    [
      { p: 'a', sips: 1, why: '5', by: null },
      { p: 'c', sips: 2, why: '5', by: null },
    ],
    [['a', 'b'], ['b', 'c']],
  )
  assert.equal(out.filter((d) => d.p === 'b').length, 1)
  assert.equal(out.find((d) => d.p === 'b').sips, 2)
  // King's Cup: the mate keeps company with one sip
  out = R.expandMates([{ p: 'a', sips: 5, why: 'kingscup', by: null }], [['a', 'b']])
  assert.equal(out[1].sips, 1)
}

// ---- reaction race
{
  const players = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, seat: i, in_game: true, removed: false }))
  const card = { id: 'x', rank: '7', seated: ['a', 'b', 'c', 'd'] }
  let r = R.raceResult(card, [{ p: 'b', t: 100 }, { p: 'a', t: 180 }, { p: 'd', t: 400 }, { p: 'c', t: 950 }], players)
  assert.deepEqual(r.losers, ['c'])
  assert.deepEqual(r.order.map((o) => o.gap), [0, 80, 300, 850])
  r = R.raceResult(card, [{ p: 'b', t: 100 }, { p: 'a', t: 180 }], players)
  assert.deepEqual(r.losers.sort(), ['a', 'c', 'd'])
  r = R.raceResult(card, [{ p: 'b', t: 100 }], players)
  assert.deepEqual(r.losers.sort(), ['a', 'c', 'd']) // the only one who tapped is safe
  r = R.raceResult(card, [], players)
  assert.deepEqual(r.losers.sort(), ['a', 'b', 'c', 'd'])
  // duplicates and outsiders are ignored; someone who left the table mid-race is not punished
  const left = players.map((p) => (p.id === 'd' ? { ...p, in_game: false } : p))
  r = R.raceResult(card, [{ p: 'z', t: 1 }, { p: 'a', t: 2 }, { p: 'a', t: 3 }, { p: 'b', t: 4 }, { p: 'c', t: 5 }], left)
  assert.deepEqual(r.order.map((o) => o.p), ['a', 'b', 'c'])
  assert.deepEqual(r.losers, ['c'])
  r = R.raceResult({ seated: ['a'] }, [{ p: 'a', t: 5 }], players)
  assert.deepEqual(r.losers, [])

  // server order: created_at first, then id
  const events = [
    { id: 5, kind: 'tap', ref: 'x', player_id: 'a', created_at: '2026-12-25T20:00:01.200000+00:00' },
    { id: 4, kind: 'tap', ref: 'x', player_id: 'b', created_at: '2026-12-25T20:00:01.500000+00:00' },
    { id: 6, kind: 'tap', ref: 'x', player_id: 'c', created_at: '2026-12-25T20:00:01.200000+00:00' },
    { id: 7, kind: 'tap', ref: 'other', player_id: 'd', created_at: '2026-12-25T20:00:01.000000+00:00' },
    { id: 8, kind: 'drink', ref: 'x', player_id: 'd', created_at: '2026-12-25T20:00:01.000000+00:00' },
  ]
  assert.deepEqual(R.collectTaps(events, 'x').map((t) => t.p), ['a', 'c', 'b'])
}

// ---- transitions are safe against double taps
{
  const rng = seeded(7)
  const players = ['a', 'b', 'c'].map((id, i) => ({ id, seat: i + 1, in_game: true, removed: false, team: 'guys' }))
  assert.equal(R.start(null, { players: players.slice(0, 1), starterId: 'a', now: 1, rng }), undefined) // needs 2
  const g0 = R.start(null, { players, starterId: 'b', now: 1, rng })
  assert.equal(g0.status, 'playing')
  assert.equal(g0.turnPlayerId, 'b')
  assert.equal(g0.deck.length, 54)
  assert.equal(R.start(g0, { players, starterId: 'a', now: 2, rng }), undefined) // already started

  assert.equal(R.draw(g0, { playerId: 'a', seated: ['a', 'b', 'c'], now: 3, rng }), undefined) // not their turn
  const g1 = R.draw(g0, { playerId: 'b', seated: ['a', 'b', 'c'], now: 3, rng })
  assert.ok(g1.card)
  assert.equal(g1.drawCount, 1)
  assert.equal(R.draw(g1, { playerId: 'b', seated: [], now: 4, rng }), undefined) // a card is already open
  assert.equal(R.passTurn(g1, { players, now: 4 }), undefined) // no skipping over an open card
  assert.equal(R.resolve(g1, { drawId: 'nope', players, now: 5, rng }), undefined)

  const g2 = R.resolve(g1, { drawId: g1.card.id, choice: { target: 'a', text: 'x' }, players, now: 5, rng, force: true })
  assert.equal(g2.card, null)
  assert.equal(g2.turnPlayerId, 'c')
  assert.equal(R.resolve(g2, { drawId: g1.card.id, players, now: 6, rng, force: true }), undefined) // already closed

  const g3 = R.passTurn(g2, { players, now: 7, expect: 'c', expectAt: g2.turnAt })
  assert.equal(g3.turnPlayerId, 'a')
  assert.equal(R.passTurn(g3, { players, now: 8, expect: 'c', expectAt: g2.turnAt }), undefined) // second tap loses
  assert.equal(R.passTurn(g3, { players, now: 8, onlyIfAway: true }), undefined) // a is at the table
  const away = players.map((p) => (p.id === 'a' ? { ...p, in_game: false } : p))
  assert.equal(R.passTurn(g3, { players: away, now: 8, onlyIfAway: true }).turnPlayerId, 'b')

  // reset keeps a running game running and a lobby a lobby
  assert.equal(R.reset(g3, { players, now: 9, rng }).status, 'playing')
  assert.equal(R.reset(g3, { players, now: 9, rng }).drawCount, 0)
  assert.equal(R.reset(null, { players, now: 9, rng }).status, 'idle')
  assert.equal(R.reset({ status: 'idle' }, { players, now: 9, rng }).turnPlayerId, null)
}

// ---- a pick card needs a valid pick unless it is force-closed
{
  const rng = seeded(11)
  const players = ['a', 'b', 'c'].map((id, i) => ({ id, seat: i + 1, in_game: true, removed: false, team: 'chicks' }))
  const base = R.newGame({ players, starterId: 'a', now: 1, rng })
  const withCard = (rank, extra = {}) => ({
    ...base,
    card: { id: 'k1', code: `${rank}S`, rank, suit: 'S', n: 1, by: 'a', at: 2, seated: ['a', 'b', 'c'], ...extra },
  })
  const kinds = (g) => g.outbox.at(-1).events.map((e) => `${e.kind}:${e.playerId}:${e.data.why ?? ''}`)

  assert.equal(R.resolve(withCard('2'), { drawId: 'k1', choice: {}, players, now: 3, rng }), undefined)
  assert.equal(R.resolve(withCard('2'), { drawId: 'k1', choice: { target: 'a' }, players, now: 3, rng }), undefined) // not yourself
  let g = R.resolve(withCard('2'), { drawId: 'k1', choice: { target: 'b' }, players, now: 3, rng })
  assert.deepEqual(kinds(g), ['pick:a:', 'drink:b:2'])
  assert.equal(g.outbox.at(-1).events[1].data.sips, 2)
  assert.equal(g.outbox.at(-1).events[1].data.by, 'a')

  g = R.resolve(withCard('4'), { drawId: 'k1', choice: { target: 'a' }, players, now: 3, rng }) // 4 can be yourself
  assert.deepEqual(kinds(g), ['pick:a:', 'drink:a:4'])
  assert.equal(g.outbox.at(-1).events[1].data.by, null)

  g = R.resolve(withCard('3'), { drawId: 'k1', players, now: 3, rng })
  assert.deepEqual(kinds(g), ['drink:a:3'])

  g = R.resolve(withCard('6'), { drawId: 'k1', players, now: 3, rng })
  assert.deepEqual(kinds(g), ['drink:a:6', 'drink:b:6', 'drink:c:6'])
  g = R.resolve(withCard('5'), { drawId: 'k1', players, now: 3, rng })
  assert.equal(g.outbox.some((o) => o.id === 'r:k1'), false) // nobody on team guys: nothing to log

  g = R.resolve(withCard('8'), { drawId: 'k1', choice: { target: 'c' }, players, now: 3, rng })
  assert.deepEqual(g.mates, [['a', 'c']])
  assert.deepEqual(kinds(g), ['pick:a:', 'mate:a:'])
  // and from now on c follows a
  const g8 = { ...g, card: { id: 'k2', code: '3H', rank: '3', suit: 'H', n: 2, by: 'a', at: 4, seated: ['a', 'b', 'c'] } }
  assert.deepEqual(kinds(R.resolve(g8, { drawId: 'k2', players, now: 5, rng })), ['drink:a:3', 'drink:c:mate'])

  assert.equal(R.resolve(withCard('J'), { drawId: 'k1', choice: { text: '   ' }, players, now: 3, rng }), undefined)
  g = R.resolve(withCard('J'), { drawId: 'k1', choice: { text: `  Sol   elle ${'x'.repeat(200)}` }, players, now: 3, rng })
  assert.equal(g.rules.length, 1)
  assert.equal(g.rules[0].text.length, R.RULE_MAX)
  assert.ok(g.rules[0].text.startsWith('Sol elle x'))
  g = R.resolve(withCard('J'), { drawId: 'k1', choice: {}, players, now: 3, rng, force: true })
  assert.equal(g.rules.length, 0)
  assert.equal(g.last.skipped, true)

  g = R.resolve(withCard('Q'), { drawId: 'k1', players, now: 3, rng })
  assert.equal(g.qm, 'a')
  assert.deepEqual(kinds(g), ['qm:a:'])

  g = R.resolve(withCard('K', { kingNo: 3 }), { drawId: 'k1', players, now: 3, rng })
  assert.equal(g.outbox.some((o) => o.id === 'r:k1'), false)
  g = R.resolve(withCard('K', { kingNo: 4 }), { drawId: 'k1', players, now: 3, rng })
  assert.deepEqual(kinds(g), ['kingscup:a:', 'drink:a:kingscup'])

  const joker = players.map((p) => (p.id === 'b' ? { ...p, team: 'joker' } : p))
  g = R.resolve({ ...withCard('JOKER'), card: { ...withCard('JOKER').card, suit: null } }, { drawId: 'k1', players: joker, now: 3, rng })
  assert.deepEqual(g.outbox.at(-1).events.map((e) => e.data.sips), [1, 2, 1])

  // race: finalise exactly once, then close without logging again
  const race = withCard('7')
  const taps = [{ p: 'b', t: 10 }, { p: 'a', t: 20 }]
  const f1 = R.finalizeRace(race, { drawId: 'k1', taps, players, now: 9 })
  assert.deepEqual(f1.card.result.losers.sort(), ['a', 'c'])
  assert.deepEqual(kinds(f1).sort(), ['drink:a:7', 'drink:c:7'])
  assert.equal(R.finalizeRace(f1, { drawId: 'k1', taps, players, now: 10 }), undefined)
  const f2 = R.resolve(f1, { drawId: 'k1', players, now: 11, rng })
  assert.equal(f2.card, null)
  assert.equal(f2.outbox.filter((o) => o.id === 'r:k1').length, 1)
  // race closed by force before any result: logged through the close instead
  const f3 = R.resolve(race, { drawId: 'k1', choice: { taps }, players, now: 11, rng, force: true })
  assert.deepEqual(kinds(f3).sort(), ['drink:a:7', 'drink:c:7'])

  // reported drinks (rule, question master) carry mates too, one hop
  const rep = R.reportEvents({ target: 'a', why: 'rule', by: 'b', ref: 'j1', keyBase: 'rule:j1:a:1', mates: [['a', 'c']], note: 'Sol elle' })
  assert.deepEqual(rep.map((e) => `${e.playerId}:${e.data.why}:${e.data.by}`), ['a:rule:b', 'c:mate:a'])
  assert.equal(new Set(rep.map((e) => e.onceKey)).size, 2)
}

// ---- play whole decks with people coming and going
function playNight(seed, decks) {
  const rng = seeded(seed)
  const teams = ['guys', 'chicks', 'joker']
  const players = Array.from({ length: 7 }, (_, i) => ({
    id: `p${i}`,
    seat: i + 1,
    in_game: i < 5,
    removed: false,
    team: teams[i % 3],
    created_at: `2026-12-25T19:00:0${i}Z`,
  }))
  const seatedIds = () => R.seatOrder(players).map((p) => p.id)
  let now = 1000
  let g = R.start(null, { players, starterId: 'p2', now, rng })
  const perDeck = new Map()
  const onceKeys = new Set()
  const drawIds = new Set()
  const cups = new Map()
  let draws = 0
  const logged = new Set()

  const collect = (doc) => {
    for (const o of doc.outbox) {
      if (logged.has(o.id)) continue
      logged.add(o.id)
      for (const e of o.events) {
        assert.ok(e.onceKey, 'every event has a onceKey')
        assert.ok(!onceKeys.has(e.onceKey), `duplicate onceKey ${e.onceKey}`)
        onceKeys.add(e.onceKey)
        assert.ok(e.playerId, 'every event names a player')
        if (e.kind === 'kingscup') cups.set(doc.deckNoAt ?? e.ref, true)
      }
      // within one batch nobody is told to drink twice for the same reason, and mates do not chain
      const drinks = o.events.filter((e) => e.kind === 'drink')
      const primary = new Set(drinks.filter((e) => e.data.why !== 'mate').map((e) => e.playerId))
      for (const d of drinks.filter((e) => e.data.why === 'mate')) {
        assert.ok(primary.has(d.data.by), 'a mate drink is caused by someone who really drank')
        assert.ok(!primary.has(d.playerId), 'someone already drinking gets no mate drink')
      }
      assert.equal(new Set(drinks.map((e) => e.playerId)).size, drinks.length, 'one drink per person per batch')
    }
  }

  let cupCount = 0
  let cupsThisDeck = 0
  while (g.deckNo <= decks) {
    now += 500
    // people wander off and come back
    if (rng() < 0.25) {
      const p = players[Math.floor(rng() * players.length)]
      if (rng() < 0.15) p.removed = !p.removed
      else p.in_game = !p.in_game
      if (seatedIds().length < 2) {
        players[0].in_game = true
        players[0].removed = false
        players[1].in_game = true
        players[1].removed = false
      }
    }
    const holder = players.find((p) => p.id === g.turnPlayerId)
    if (!R.isSeated(holder)) {
      const fixed = R.passTurn(g, { players, now, onlyIfAway: true })
      assert.ok(fixed, 'an away turn player can always be passed')
      g = fixed
      assert.ok(seatedIds().includes(g.turnPlayerId), 'turn lands on someone at the table')
      continue
    }
    if (rng() < 0.05) {
      const before = g.turnPlayerId
      g = R.passTurn(g, { players, now, expect: before, expectAt: g.turnAt })
      assert.ok(seatedIds().includes(g.turnPlayerId))
      continue
    }

    const deckNo = g.deckNo
    const kingsBefore = g.kings
    const drawn = R.draw(g, { playerId: g.turnPlayerId, seated: seatedIds(), now, rng })
    assert.ok(drawn, 'the turn player can draw')
    assert.equal(R.draw(drawn, { playerId: g.turnPlayerId, seated: seatedIds(), now, rng }), undefined)
    g = drawn
    draws += 1
    assert.equal(g.drawCount, draws)
    assert.equal(g.card.n, draws)
    assert.ok(!drawIds.has(g.card.id))
    drawIds.add(g.card.id)
    const seenCodes = perDeck.get(deckNo) || new Set()
    assert.ok(!seenCodes.has(g.card.code), `card ${g.card.code} dealt twice in deck ${deckNo}`)
    seenCodes.add(g.card.code)
    perDeck.set(deckNo, seenCodes)
    if (g.card.rank === 'K') {
      assert.equal(g.kings, kingsBefore + 1)
      assert.equal(g.card.kingNo, g.kings)
      assert.ok(g.kings <= 4)
    } else {
      assert.equal(g.kings, kingsBefore)
    }
    collect(g)

    const card = g.card
    const others = seatedIds().filter((id) => id !== card.by)
    const choice = {}
    let force = false
    const def = R.CARDS[card.rank]
    if (def.kind === 'pick') {
      if (rng() < 0.12 || !others.length) force = true
      else choice.target = others[Math.floor(rng() * others.length)]
    } else if (def.kind === 'rule') {
      if (rng() < 0.2) force = true
      else choice.text = `kural ${draws}`
    } else if (def.kind === 'race') {
      const taps = seatedIds()
        .filter(() => rng() < 0.8)
        .map((p) => ({ p, t: now + Math.floor(rng() * 4000) }))
        .sort((a, b) => a.t - b.t)
      if (rng() < 0.7) {
        const fin = R.finalizeRace(g, { drawId: card.id, taps, players, now })
        assert.ok(fin)
        assert.equal(R.finalizeRace(fin, { drawId: card.id, taps, players, now }), undefined)
        g = fin
        collect(g)
      } else {
        choice.taps = taps
        force = true
      }
    }
    // the player after the drawer may have left in the meantime
    if (rng() < 0.2) players[Math.floor(rng() * players.length)].in_game = rng() < 0.5
    if (seatedIds().length < 2) {
      players[0].in_game = true
      players[0].removed = false
      players[1].in_game = true
      players[1].removed = false
    }

    const wasFourth = card.rank === 'K' && card.kingNo === 4
    const closed = R.resolve(g, { drawId: card.id, choice, players, now, rng, force })
    assert.ok(closed, `card ${card.rank} resolves`)
    assert.equal(R.resolve(closed, { drawId: card.id, choice, players, now, rng, force }), undefined)
    const cupEvents = (closed.outbox.find((o) => o.id === `r:${card.id}`)?.events || []).filter((e) => e.kind === 'kingscup')
    assert.equal(cupEvents.length, wasFourth ? 1 : 0, 'King’s Cup exactly on the fourth king')
    if (wasFourth) {
      cupCount += 1
      cupsThisDeck += 1
    }
    g = closed
    collect(g)
    assert.equal(g.card, null)
    assert.ok(seatedIds().includes(g.turnPlayerId), 'turn lands on someone at the table')
    assert.ok(g.rules.length <= R.MAX_RULES)
    for (const m of g.mates) assert.notEqual(m[0], m[1])

    if (g.deckNo !== deckNo) {
      // the deck ran out: all 54 were dealt, counters reset, rules kept
      assert.equal(perDeck.get(deckNo).size, 54)
      assert.equal(cupsThisDeck, 1, 'one King’s Cup per deck')
      cupsThisDeck = 0
      assert.equal(g.deck.length, 54)
      assert.equal(new Set(g.deck).size, 54)
      assert.equal(g.kings, 0)
      assert.deepEqual(g.mates, [])
      assert.equal(g.notice.kind, 'reshuffle')
      assert.equal(g.notice.deckNo, g.deckNo)
    } else {
      assert.equal(g.deck.length, 54 - perDeck.get(deckNo).size)
    }
  }
  assert.equal(draws, decks * 54)
  assert.equal(cupCount, decks)
  return { draws, events: onceKeys.size }
}

let total = 0
for (let seed = 1; seed <= 40; seed += 1) total += playNight(seed, 3).events

// ---- scoreboard
{
  const events = [
    { kind: 'drink', player_id: 'a', data: { sips: 2 } },
    { kind: 'drink', player_id: 'b', data: { sips: 5 } },
    { kind: 'drink', player_id: 'a', data: { sips: 1 } },
    { kind: 'tap', player_id: 'a', data: {} },
  ]
  assert.deepEqual(R.scoreboard(events), [
    { id: 'b', sips: 5, drinks: 1 },
    { id: 'a', sips: 3, drinks: 2 },
  ])
}

console.log(`rules ok: 40 nights x 3 decks, ${total} events, no invariant broken`)
