// Several "phones" play Kings against one fake server and do everything at the same moment:
// start together, skip together, close a card together, finish a race together. Checks that
// each move happens once and each event is logged once, even when a phone drops off mid-move.
//   node src/features/game/test/logic.test.mjs
import assert from 'node:assert/strict'
import { register } from 'node:module'
import * as R from '../rules.js'

register('./hooks.mjs', import.meta.url)

const IDS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']
const TEAMS = ['guys', 'chicks', 'joker']

function freshServer() {
  globalThis.__kings = {
    docs: {},
    events: [],
    nextId: 0,
    writes: 0,
    clock: Date.UTC(2026, 11, 25, 20, 0, 0),
    offline: new Set(),
    players: IDS.map((id, i) => ({
      id,
      name: id.toUpperCase(),
      seat: i + 1,
      team: TEAMS[i % 3],
      in_game: true,
      removed: false,
      created_at: `2026-12-25T19:00:0${i}Z`,
    })),
  }
  return globalThis.__kings
}

let run = 0
async function phones() {
  run += 1
  const out = {}
  for (const id of IDS) {
    // a new module instance per phone and per run (module state must not leak between them)
    const logic = await import(`../logic.js?phone=${id}&run=${run}`)
    const store = await import(`./fake-store.mjs?phone=${id}&run=${run}`)
    out[id] = { id, logic, store }
  }
  return out
}

const rand = (list) => list[Math.floor(Math.random() * list.length)]
const sample = (list, n) => list.slice().sort(() => Math.random() - 0.5).slice(0, n)

async function night(draws) {
  const server = freshServer()
  const ph = await phones()
  const all = Object.values(ph)
  const sync = () => Promise.all(all.map((p) => p.store.api.refresh()))
  const game = () => server.docs.game?.data
  const seated = () => R.seatOrder(server.players).map((p) => p.id)

  // contract signatures
  assert.equal(ph.p1.logic.resetGame.length, 0)
  assert.equal(ph.p1.logic.skipTurn.length, 0)
  await assert.rejects(() => ph.p1.logic.skipTurn(), /başlamadı/)

  // everyone presses start at once: one game
  const started = await Promise.all(all.map((p) => p.logic.startGame()))
  assert.equal(started.filter((r) => r.ok).length, 1, 'exactly one start wins')
  assert.equal(game().status, 'playing')
  assert.equal(game().deck.length, 54)
  const gameId = game().gameId
  await sync()

  let made = 0
  let expectCups = 0
  let racesFinalised = 0
  let swept = 0
  while (made < draws) {
    server.clock += 400
    await sync()

    // people come and go
    if (Math.random() < 0.2) {
      const p = rand(server.players)
      p.in_game = !p.in_game
      if (seated().length < 2) {
        server.players[0].in_game = true
        server.players[1].in_game = true
      }
    }

    let g = game()
    assert.equal(g.gameId, gameId)
    assert.equal(g.card, null)

    // the turn player left: every phone notices and tries to fix it
    if (!seated().includes(g.turnPlayerId)) {
      const writes = server.writes
      await Promise.all(sample(all, 4).map((p) => p.logic.fixTurn()))
      assert.equal(server.writes, writes + 1, 'a stuck turn is fixed by exactly one write')
      assert.ok(seated().includes(game().turnPlayerId))
      continue
    }

    // the turn player walked off without a word: two people bench them at once
    if (Math.random() < 0.05 && seated().length > 2) {
      const before = g.turnPlayerId
      const want = R.nextTurn(before, server.players)
      const writes = server.writes
      await Promise.all(sample(all.filter((p) => p.id !== before), 2).map((p) => p.logic.benchPlayer(before)))
      assert.equal(server.writes, writes + 1, 'benching passes the turn once')
      assert.ok(!seated().includes(before))
      assert.equal(game().turnPlayerId, want)
      continue
    }

    // three people tap "skip" in the same instant: the turn moves one seat
    if (Math.random() < 0.08) {
      const before = g.turnPlayerId
      const want = R.nextTurn(before, server.players)
      const writes = server.writes
      await Promise.all(sample(all, 3).map((p) => p.logic.skipTurn()))
      assert.equal(server.writes, writes + 1, 'three skips pass the turn once')
      assert.equal(game().turnPlayerId, want)
      continue
    }

    // draw: the turn player double-taps, someone else tries too
    const drawer = ph[g.turnPlayerId]
    const other = ph[rand(IDS.filter((id) => id !== drawer.id))]
    const offlineDraw = Math.random() < 0.1
    if (offlineDraw) server.offline.add(drawer.id)
    const writes = server.writes
    await Promise.all([drawer.logic.drawCard(), drawer.logic.drawCard(), other.logic.drawCard()])
    server.offline.delete(drawer.id)
    assert.equal(server.writes, writes + 1, 'one card per turn')
    made += 1
    g = game()
    const card = g.card
    assert.ok(card)
    assert.equal(card.by, drawer.id)
    assert.equal(card.n, made)
    assert.equal(g.drawCount, made)
    if (offlineDraw) {
      // the drawer's phone lost its connection right after the draw: another phone logs it
      assert.equal(server.events.filter((e) => e.kind === 'draw' && e.ref === card.id).length, 0)
      server.clock += 9000
      await sync()
      await Promise.all(sample(all, 3).map((p) => p.logic.sweepOutbox()))
      swept += 1
    }
    const drawRows = server.events.filter((e) => e.kind === 'draw' && e.ref === card.id)
    assert.equal(drawRows.length, 1, 'the draw is logged once')
    assert.deepEqual(drawRows[0].data, { rank: card.rank, suit: card.suit, n: made })
    assert.equal(drawRows[0].player_id, drawer.id)
    await sync()

    const def = R.CARDS[card.rank]
    const fourth = card.rank === 'K' && card.kingNo === 4
    if (fourth) expectCups += 1

    if (def.kind === 'race') {
      // some tap, some do not; one double-taps
      const racers = seated().filter((id) => card.seated.includes(id))
      const tappers = racers.filter(() => Math.random() < 0.75)
      for (const id of sample(tappers, tappers.length)) {
        server.clock += 37
        await ph[id].logic.tapRace(card.id)
      }
      if (tappers.length) await ph[tappers[0]].logic.tapRace(card.id)
      assert.equal(server.events.filter((e) => e.kind === 'tap' && e.ref === card.id).length, tappers.length)
      // every phone sees the end at the same moment
      const w = server.writes
      const results = await Promise.all(all.map((p) => p.logic.finalizeRace(card.id)))
      assert.equal(results.filter((r) => r.ok).length, 1, 'one phone finalises the race')
      assert.equal(server.writes, w + 1)
      racesFinalised += 1
      const result = game().card.result
      assert.ok(result)
      const taps = R.collectTaps(server.events, card.id)
      const expected = R.raceResult(card, taps, server.players)
      assert.deepEqual(result.losers.slice().sort(), expected.losers.slice().sort())
      const raceDrinks = server.events.filter((e) => e.kind === 'drink' && e.ref === card.id && e.data.why === '7')
      assert.deepEqual(raceDrinks.map((e) => e.player_id).sort(), expected.losers.slice().sort(), 'each loser drinks once')
      await sync()
    }

    // close the card: the drawer answers while someone else hits "close" at the same time
    const choice = {}
    const others = seated().filter((id) => id !== drawer.id)
    if (def.kind === 'pick' && others.length) choice.target = rand(others)
    if (def.kind === 'rule') choice.text = `kural ${made}`
    const offlineClose = Math.random() < 0.12
    if (offlineClose) server.offline.add(drawer.id)
    const closers = [drawer.logic.resolveCard(card.id, choice)]
    if (def.kind === 'pick' && !others.length) closers.push(drawer.logic.closeCard(card.id))
    if (Math.random() < 0.35) closers.push(other.logic.closeCard(card.id))
    if (Math.random() < 0.15) closers.push(drawer.logic.resolveCard(card.id, choice))
    const w2 = server.writes
    await Promise.all(closers)
    server.offline.delete(drawer.id)
    assert.equal(server.writes, w2 + 1, 'the card is closed once')
    g = game()
    assert.equal(g.card, null)
    assert.equal(g.last.id, card.id)
    assert.ok(seated().includes(g.turnPlayerId), 'turn lands on someone at the table')

    // whatever was not logged because a phone dropped off is logged by the others
    server.clock += 9000
    await sync()
    const entry = g.outbox.find((o) => o.id === `r:${card.id}`)
    const missing = (entry?.events || []).filter((e) => !server.events.some((x) => x.once_key === e.onceKey))
    if (missing.length) swept += 1
    await Promise.all(sample(all, 3).map((p) => p.logic.sweepOutbox()))
    for (const e of entry?.events || []) {
      assert.equal(server.events.filter((x) => x.once_key === e.onceKey).length, 1, `${e.onceKey} logged once`)
    }

    // what the log says about this card
    const mine = server.events.filter((e) => e.ref === card.id)
    const drinks = mine.filter((e) => e.kind === 'drink')
    const keyOf = (e) => `${e.player_id}:${e.data.why}`
    assert.equal(new Set(drinks.map(keyOf)).size, drinks.length, 'nobody drinks twice for one card and reason')
    assert.ok(mine.filter((e) => e.kind === 'pick').length <= 1)
    assert.equal(mine.filter((e) => e.kind === 'kingscup').length, fourth ? 1 : 0)
    if (fourth) assert.equal(drinks.filter((e) => e.data.why === 'kingscup' && e.player_id === drawer.id).length, 1)
    if (card.rank === '3') assert.deepEqual(drinks.filter((e) => e.data.why === '3').map((e) => e.player_id), [drawer.id])
    if (g.last.target && card.rank !== '8') {
      assert.equal(drinks.filter((e) => e.data.why === card.rank && e.player_id === g.last.target).length, 1)
    }
    if (card.rank === '8' && g.last.target) {
      assert.equal(mine.filter((e) => e.kind === 'mate' && e.data.mate === g.last.target).length, 1)
    }
    if (card.rank === 'Q') assert.equal(g.qm, drawer.id)
    for (const d of drinks.filter((e) => e.data.why === 'mate')) {
      assert.ok(drinks.some((e) => e.player_id === d.data.by && e.data.why !== 'mate'), 'mate drinks follow a real drink')
    }

    // a rule gets broken and two phones report it in the same breath
    if (g.rules.length && Math.random() < 0.3) {
      await sync()
      const rule = rand(g.rules)
      const target = rand(seated())
      const before = server.events.filter((e) => e.kind === 'drink' && e.data.why === 'rule').length
      const [a, b] = sample(all, 2)
      await Promise.all([a.logic.reportRuleBreak(rule.id, target), b.logic.reportRuleBreak(rule.id, target)])
      const after = server.events.filter((e) => e.kind === 'drink' && e.data.why === 'rule').length
      assert.equal(after, before + 1, 'a rule break reported twice is one drink')
    }
    if (g.qm && Math.random() < 0.2) {
      await sync()
      const target = rand(seated().filter((id) => id !== g.qm))
      if (target) {
        const before = server.events.filter((e) => e.kind === 'drink' && e.data.why === 'qm').length
        await rand(all).logic.reportQmAnswer(target)
        const row = server.events.filter((e) => e.kind === 'drink' && e.data.why === 'qm').at(-1)
        assert.equal(server.events.filter((e) => e.kind === 'drink' && e.data.why === 'qm').length, before + 1)
        assert.equal(row.player_id, target)
        assert.equal(row.data.by, g.qm)
      }
    }
  }

  // the whole log
  const drawsLogged = server.events.filter((e) => e.kind === 'draw')
  assert.deepEqual(drawsLogged.map((e) => e.data.n).sort((a, b) => a - b), Array.from({ length: draws }, (_, i) => i + 1))
  assert.equal(server.events.filter((e) => e.kind === 'kingscup').length, expectCups)
  const keys = server.events.map((e) => e.once_key).filter(Boolean)
  assert.equal(new Set(keys).size, keys.length)
  for (const e of server.events) {
    if (e.kind === 'drink') {
      assert.ok(Number.isFinite(e.data.sips) && e.data.sips > 0)
      assert.ok(typeof e.data.why === 'string')
      assert.ok('by' in e.data)
    }
  }

  // host reset: a running game keeps running with a fresh deck
  await sync()
  await ph.p1.logic.resetGame()
  assert.equal(game().status, 'playing')
  assert.equal(game().drawCount, 0)
  assert.equal(game().deck.length, 54)
  assert.notEqual(game().gameId, gameId)

  return { events: server.events.length, expectCups, racesFinalised, swept }
}

const totals = { events: 0, expectCups: 0, racesFinalised: 0, swept: 0 }
for (let i = 0; i < 6; i += 1) {
  const r = await night(120)
  for (const k of Object.keys(totals)) totals[k] += r[k]
}
assert.ok(totals.racesFinalised > 0 && totals.swept > 0 && totals.expectCups > 0)
console.log(
  `logic ok: 6 nights x 120 cards, ${totals.events} events, ${totals.racesFinalised} races, ` +
    `${totals.expectCups} King's Cups, ${totals.swept} dropped logs recovered`,
)
