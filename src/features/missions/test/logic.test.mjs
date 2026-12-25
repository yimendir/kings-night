// node src/features/missions/test/logic.test.mjs
// Runs the real logic.js on several fake "phones" against one in-memory server: slow writes,
// stale local state, double taps, two phones confirming at once, dropped connections.
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { SOLO_POOL, pairKey, pickSolo, soloWorth } from '../pure.js'

const T0 = Date.UTC(2026, 11, 25, 20, 0, 0)
const N = 15
const srv = {
  clock: T0,
  seq: 0,
  players: Array.from({ length: N }, (_, i) => ({ id: `p${i}`, name: `Kişi ${i}`, team: 'joker', emoji: '🎄', removed: false })),
  docs: {},
  events: [],
  missions: [],
  photos: [],
  quotes: [],
  failEvents: false,
  failMissions: 0,
  loseMissionsAnswer: false,
}
globalThis.__server = srv
globalThis.__toasts = []
globalThis.window = globalThis
register('./hooks.mjs', import.meta.url)

// the deal throttle looks at the wall clock: let the test fast-forward it
const realNow = Date.now.bind(Date)
let skew = 0
Date.now = () => realNow() + skew

const phones = new Map()
async function phone(key) {
  if (!phones.has(key)) {
    const query = key.includes('&') ? key : `phone=${key}`
    const logic = await import(`../logic.js?${query}`)
    const store = await import(`./fake-store.mjs?${query}`)
    phones.set(key, { ...logic, sync: () => store.api.refresh(), party: store.getParty })
  }
  return phones.get(key)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(check, label, ms = 4000) {
  const end = realNow() + ms
  while (realNow() < end) {
    if (check()) return
    await sleep(10)
  }
  assert.fail(`timed out: ${label}`)
}
const solo = (id, status) => srv.missions.filter((m) => m.kind === 'solo' && m.player_id === id && (!status || m.status === status))
const pairOf = (id, round) => srv.missions.filter((m) => m.kind === 'pair' && m.player_id === id && m.round === round)
const found = (id, round) => srv.events.filter((e) => e.kind === 'pair_found' && e.player_id === id && e.ref === `pair:${round}`)
const stamp = () => new Date((srv.clock += 1)).toISOString()
async function syncAll() {
  await Promise.all([...phones.values()].map((p) => p.sync()))
}

// ---------------------------------------------------------------- solo: dealing
{
  const p0 = await phone('p0')
  // five triggers at once (every screen calls tend on every change): still one mission
  await Promise.all([p0.tend(), p0.tend(), p0.tend(), p0.tend(), p0.tend()])
  await sleep(120)
  assert.equal(solo('p0').length, 1, 'exactly one mission dealt')
  assert.equal(solo('p0')[0].status, 'active')
  assert.equal(solo('p0')[0].points, 0)
  assert.ok(SOLO_POOL.find((t) => t.id === solo('p0')[0].data.poolId).start, 'gentle first mission')

  // the same guest on two devices: both deal, then both agree on the oldest
  const tabA = await phone('phone=p1&tab=a')
  const tabB = await phone('phone=p1&tab=b')
  await Promise.all([tabA.tend(), tabB.tend()])
  await sleep(80)
  assert.equal(solo('p1', 'active').length, 2, 'two devices raced')
  await Promise.all([tabA.sync(), tabB.sync()])
  await Promise.all([tabA.tend(), tabB.tend()])
  await until(() => solo('p1', 'active').length === 1, 'duplicate resolved')
  const [first, second] = solo('p1')
  assert.equal(first.status, 'active', 'the oldest stays')
  assert.equal(second.status, 'skipped')
  await sleep(80)
  assert.equal(solo('p1').length, 2, 'and nobody deals a third')
}

// the whole pool for one guest: no repeats, right points, one log line each, then a graceful stop
{
  const p0 = await phone('p0')
  let guard = 0
  for (;;) {
    guard += 1
    assert.ok(guard <= SOLO_POOL.length + 2, 'dealing never ends')
    skew += 10000
    await until(() => solo('p0', 'active').length === 1 || guard > SOLO_POOL.length, 'next mission')
    const cur = solo('p0', 'active')[0]
    if (!cur) break
    if (cur.data.type === 'auto') {
      const row = { id: `x${(srv.seq += 1)}`, player_id: 'p0', created_at: stamp() }
      if (cur.data.auto === 'photo') srv.photos.unshift(row)
      else if (cur.data.auto === 'quote') srv.quotes.unshift({ ...row, text: 'duydum' })
      else srv.events.push({ id: (srv.seq += 1), kind: 'draw', player_id: 'p0', ref: 'd1', data: {}, once_key: null, created_at: stamp() })
      await p0.sync()
      p0.tend()
      await until(() => srv.missions.find((m) => m.id === cur.id).status === 'done', `auto ${cur.data.poolId}`)
    } else if (guard % 4 === 0) {
      await p0.skipSolo(cur.id)
    } else {
      const row = await p0.completeSolo(cur.id, { answer: '  Lizbon  ', withIds: ['p3'] })
      assert.equal(row.status, 'done')
      assert.equal(row.points, soloWorth(cur))
      assert.equal(row.data.answer, 'Lizbon')
      assert.deepEqual(row.data.with, ['p3'])
      assert.equal(row.data.poolId, cur.data.poolId, 'data is kept, not replaced')
      p0.tend()
    }
    if (solo('p0').length === SOLO_POOL.length && !solo('p0', 'active').length) break
  }
  await sleep(150)
  const all = solo('p0')
  assert.equal(all.length, SOLO_POOL.length, 'saw the whole pool')
  assert.equal(new Set(all.map((m) => m.data.poolId)).size, SOLO_POOL.length, 'no mission twice')
  assert.equal(solo('p0', 'active').length, 0)
  assert.ok(pickSolo({ meId: 'p0', players: srv.players, mine: all }).exhausted)
  for (const m of all) {
    const logs = srv.events.filter((e) => e.kind === 'mission_done' && e.ref === m.id)
    if (m.status === 'done') {
      assert.equal(m.points, soloWorth(m))
      assert.equal(logs.length, 1, `one mission_done for ${m.data.poolId}`)
      assert.equal(logs[0].player_id, 'p0')
      assert.deepEqual({ kind: logs[0].data.kind, title: logs[0].data.title, points: logs[0].data.points }, { kind: 'solo', title: m.title, points: m.points })
    } else {
      assert.equal(m.status, 'skipped')
      assert.equal(m.points, 0, 'a skipped mission pays nothing')
      assert.equal(logs.length, 0)
    }
  }
  assert.ok(all.filter((m) => m.status === 'skipped').length >= 5)
  assert.ok(globalThis.__toasts.some((t) => /Görev tamam/.test(t)), 'auto completion tells the guest')
  // exhausted: more tending writes nothing
  await p0.tend()
  await sleep(80)
  assert.equal(solo('p0').length, SOLO_POOL.length)
}

// a finished mission whose event was lost gets its event later, exactly once
{
  const p2 = await phone('p2')
  await p2.tend()
  await until(() => solo('p2', 'active').length === 1, 'p2 mission')
  const m = solo('p2', 'active')[0]
  Object.assign(m, { status: 'done', points: soloWorth(m), done_at: stamp() })
  await p2.sync()
  await Promise.all([p2.tend(), p2.tend()])
  await until(() => srv.events.some((e) => e.kind === 'mission_done' && e.ref === m.id), 'repair event')
  await sleep(80)
  assert.equal(srv.events.filter((e) => e.kind === 'mission_done' && e.ref === m.id).length, 1)
}

// ---------------------------------------------------------------- pair rounds
let groups1
{
  const p0 = await phone('p0')
  const p1 = await phone('p1')
  await syncAll()
  // two hosts (and a double tap) at the same moment: one round, one set of words
  const results = await Promise.all([p0.startPairRound(), p0.startPairRound(), p1.startPairRound()])
  assert.equal(results.filter((r) => r.ok).length, 1, 'exactly one start wins')
  for (const r of results.filter((x) => !x.ok)) assert.equal(typeof r.message, 'string')
  const win = results.find((r) => r.ok)
  assert.equal(win.round, 1)
  assert.equal(win.pairs.length, 7)
  assert.equal(srv.docs.pairs.data.round, 1)
  assert.equal(typeof srv.docs.pairs.data.startedAt, 'number')
  const round1 = srv.missions.filter((m) => m.kind === 'pair' && m.round === 1)
  assert.equal(round1.length, N)
  assert.equal(new Set(round1.map((m) => m.player_id)).size, N)
  // tapping again right after is still a double tap
  const again = await p1.startPairRound()
  assert.equal(again.ok, false)
  assert.equal(srv.docs.pairs.data.round, 1)
  groups1 = win.pairs
}

{
  await Promise.all(srv.players.map((p) => phone(p.id)))
  await syncAll()
  const duos = groups1.filter((g) => g.playerIds.length === 2)
  const trio = groups1.find((g) => g.playerIds.length === 3)
  const [a, b] = duos[0].playerIds
  const [c, d] = duos[1].playerIds
  const [e, f] = duos[2].playerIds
  const [t1, t2, t3] = trio.playerIds
  const A = await phone(a)
  const B = await phone(b)

  // wrong guess -> sip + cooldown on the server clock
  let res = await A.guessPair(c)
  assert.equal(res.result, 'miss')
  assert.equal(res.left, 2)
  const missEv = srv.events.at(-1)
  assert.deepEqual([missEv.kind, missEv.player_id, missEv.ref, missEv.data], ['pair_miss', a, 'pair:1', { guessed: c, round: 1 }])
  assert.equal(res.until, Date.parse(missEv.created_at) + 90000)
  res = await A.guessPair(b)
  assert.equal(res.result, 'cooldown', 'even the right person has to wait')
  assert.equal(found(a, 1).length, 0)
  srv.clock += 89000
  assert.equal((await A.guessPair(b)).result, 'cooldown')
  srv.clock += 2000
  assert.equal((await A.guessPair(d)).result, 'miss')
  srv.clock += 91000
  res = await A.guessPair(t1)
  assert.deepEqual([res.result, res.left, res.until], ['miss', 0, 0])
  srv.clock += 91000
  assert.equal((await A.guessPair(b)).result, 'locked', 'three wrong guesses end my guessing')
  assert.equal(srv.events.filter((x) => x.kind === 'pair_miss' && x.player_id === a).length, 3)

  // ...but my partner can still find me. First pair of the round: 40 each.
  res = await B.guessPair(a)
  assert.deepEqual(res, { result: 'found', partnerId: a, points: 40 })
  assert.equal(found(a, 1).length, 1)
  assert.equal(found(b, 1).length, 1)
  assert.deepEqual(found(a, 1)[0].data, { partner: b, round: 1, points: 40 })
  assert.deepEqual(found(b, 1)[0].data, { partner: a, round: 1, points: 40 })
  assert.deepEqual(pairOf(a, 1).map((m) => [m.status, m.points]), [['done', 40]])
  assert.deepEqual(pairOf(b, 1).map((m) => [m.status, m.points]), [['done', 40]])
  assert.equal(B.foundOnThisPhone(1), true)
  assert.equal(A.foundOnThisPhone(1), false, "a's phone should announce it")
  await A.sync()
  assert.equal((await A.guessPair(b)).result, 'found', 'tapping after the fact is harmless')
  assert.equal(found(a, 1).length, 1)

  // both partners confirm in the same instant, with state that has not heard of pair one yet
  const C = await phone(c)
  const D = await phone(d)
  const both = await Promise.all([C.guessPair(d), D.guessPair(c)])
  assert.deepEqual(both.map((r) => r.result), ['found', 'found'])
  assert.equal(found(c, 1).length, 1, 'one event per guest')
  assert.equal(found(d, 1).length, 1)
  const pts = found(c, 1)[0].data.points
  assert.equal(found(d, 1)[0].data.points, pts)
  assert.deepEqual(both.map((r) => r.points), [pts, pts], 'both phones show the points that were logged')
  assert.deepEqual(pairOf(c, 1).map((m) => [m.status, m.points]), [['done', pts]])
  assert.deepEqual(pairOf(d, 1).map((m) => [m.status, m.points]), [['done', pts]])
  assert.equal(pts, 40, 'stale phones can tie for first: accepted')

  // a trio: two find each other, the third finds one of them later
  await syncAll()
  const T1 = await phone(t1)
  const T3 = await phone(t3)
  res = await T1.guessPair(t2)
  assert.deepEqual(res, { result: 'found', partnerId: t2, points: 20 }) // third group of the round
  await syncAll()
  res = await T3.guessPair(t1)
  assert.equal(res.result, 'found')
  assert.equal(res.partnerId, t1)
  assert.equal(found(t1, 1).length, 1, 'no second event for the one who was already matched')
  assert.equal(found(t1, 1)[0].data.partner, t2)
  assert.equal(found(t3, 1)[0].data.partner, t1)
  assert.deepEqual(pairOf(t1, 1).map((m) => [m.status, m.points]), [['done', 20]])
  assert.deepEqual(pairOf(t3, 1).map((m) => [m.status, m.points]), [['done', res.points]])

  // the phone that guessed died right after logging the events: each owner repairs their own row
  srv.events.push(
    { id: (srv.seq += 1), kind: 'pair_found', player_id: e, ref: 'pair:1', data: { partner: f, round: 1, points: 20 }, once_key: `pair_found:1:${e}`, created_at: stamp() },
    { id: (srv.seq += 1), kind: 'pair_found', player_id: f, ref: 'pair:1', data: { partner: e, round: 1, points: 20 }, once_key: `pair_found:1:${f}`, created_at: stamp() },
  )
  const E = await phone(e)
  await E.sync()
  E.tend()
  await until(() => pairOf(e, 1)[0].status === 'done', 'owner marks own pair mission done')
  assert.equal(pairOf(e, 1)[0].points, 20)
  assert.equal(pairOf(f, 1)[0].status, 'active', "f's phone has not looked yet")

  // a failed write on a correct guess changes nothing and can simply be tried again
  const g = duos[3].playerIds
  const G = await phone(g[0])
  await G.sync()
  srv.failEvents = true
  await assert.rejects(() => G.guessPair(g[1]), /offline/)
  srv.failEvents = false
  assert.equal(found(g[0], 1).length, 0)
  assert.equal(G.foundOnThisPhone(1), false)
  assert.equal(pairOf(g[0], 1)[0].status, 'active')
  res = await G.guessPair(g[1])
  assert.equal(res.result, 'found')

  // ---- round 2
  srv.clock += 10 * 60000
  const host = await phone('p0')
  await host.sync()
  const unfinished = srv.missions.filter((m) => m.kind === 'pair' && m.round === 1 && m.status === 'active').map((m) => m.id)
  assert.ok(unfinished.length >= 3)
  const r2 = await host.startPairRound()
  assert.equal(r2.ok, true)
  assert.equal(r2.round, 2)
  for (const id of unfinished) assert.equal(srv.missions.find((m) => m.id === id).status, 'expired')
  assert.equal(srv.missions.filter((m) => m.kind === 'pair' && m.round === 1 && m.status === 'done').length, 10) // a b c d t1 t2 t3 e g g
  const words1 = new Set(groups1.map((x) => x.word))
  for (const x of r2.pairs) assert.ok(!words1.has(x.word), `"${x.word}" came back in round 2`)
  const before = new Set(groups1.flatMap((x) => x.playerIds.flatMap((i) => x.playerIds.filter((j) => j !== i).map((j) => pairKey(i, j)))))
  for (const x of r2.pairs) assert.ok(!before.has(pairKey(x.playerIds[0], x.playerIds[1])), 'someone got the same partner again')
  assert.equal(srv.missions.filter((m) => m.kind === 'pair' && m.round === 2).length, N)

  // f only looks now: the round-1 mission was expired meanwhile, the event still earns the points
  const F = await phone(f)
  await F.sync()
  F.tend()
  await until(() => pairOf(f, 1)[0].status === 'done', 'late repair beats the expiry')
  assert.equal(pairOf(f, 1)[0].points, 20)

  // new round, clean slate for the guest who ran out of guesses
  await syncAll()
  const partner2 = pairOf(a, 2)[0].data.partnerIds[0]
  res = await A.guessPair(partner2)
  assert.deepEqual(res, { result: 'found', partnerId: partner2, points: 40 })

  // ---- round 3: the first write fails outright
  srv.clock += 5 * 60000
  await host.sync()
  srv.failMissions = 1
  const r3 = await host.startPairRound()
  assert.equal(r3.ok, true)
  assert.equal(srv.missions.filter((m) => m.kind === 'pair' && m.round === 3).length, N, 'retried once')

  // ---- round 4: the write lands but the answer is lost
  srv.clock += 5 * 60000
  await host.sync()
  srv.loseMissionsAnswer = true
  const r4 = await host.startPairRound()
  assert.equal(r4.ok, true)
  assert.equal(srv.missions.filter((m) => m.kind === 'pair' && m.round === 4).length, N, 'not written twice')

  // ---- round 5: it cannot be dealt at all -> a clear error, and a few seconds later it can be redone
  srv.clock += 5 * 60000
  await host.sync()
  srv.failMissions = 2
  await assert.rejects(() => host.startPairRound(), /Kelimeler dağıtılamadı/)
  assert.equal(srv.docs.pairs.data.round, 5)
  assert.equal((await host.startPairRound()).ok, false, 'too soon to tell a failed deal from a slow one')
  srv.clock += 4000
  const r6 = await host.startPairRound()
  assert.deepEqual([r6.ok, r6.round], [true, 6])
  assert.equal(srv.missions.filter((m) => m.kind === 'pair' && m.round === 6).length, N)
  assert.equal((await host.startPairRound()).ok, false, 'but a dealt round still shrugs off a double tap')
  assert.equal(srv.docs.pairs.data.round, 6)

  // words never repeated across the rounds so far (6 rounds x 7 words < the list)
  const dealt = srv.missions.filter((m) => m.kind === 'pair')
  const wordRounds = new Map()
  for (const m of dealt) wordRounds.set(m.data.word, (wordRounds.get(m.data.word) || new Set()).add(m.round))
  for (const [word, rounds] of wordRounds) assert.equal(rounds.size, 1, `"${word}" used in rounds ${[...rounds]}`)

  // a lone guest cannot start a round
  srv.players.forEach((p, i) => (p.removed = i > 0))
  await host.sync()
  await assert.rejects(() => host.startPairRound(), /en az 2/)
  assert.equal(srv.docs.pairs.data.round, 6)
}

console.log(`ok · ${srv.events.length} event, ${srv.missions.length} görev satırı, ${phones.size} telefon`)
process.exit(0)
