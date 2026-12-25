// Arena simulation: pure, no DOM, no network. The TV page owns one of these and steps it every frame.
// World is 1600 x 900 units. Sumo rules: a dash shoves whoever it hits, and whoever ends up outside
// the circle is out. The circle shrinks, so sooner or later somebody goes over the edge.

export const W = 1600
export const H = 900
export const CX = W / 2
export const CY = H / 2

export const CFG = {
  R: 34, // player radius
  SPEED: 280, // units per second
  DASH_SPEED: 1080,
  DASH_MS: 170,
  COOLDOWN_MS: 850,
  RECOVER_MS: 320, // slow and exposed after a dash
  INVULN_MS: 260, // one dash shoves once
  STUN_MS: 380, // barely any steering right after being shoved
  KNOCK: 1250,
  HP: 1,
  ZONE_START: 405,
  ZONE_END: 120,
  ZONE_HOLD_MS: 14000,
  ZONE_SHRINK_MS: 70000,
  ZONE_TICK_MS: 650, // outside the circle for this long: out (a moment to scramble back in)
  CREDIT_MS: 3000, // a fall this soon after a shove counts for whoever shoved
  COUNTDOWN_MS: 3500,
  IDLE_MS: 2600, // no input for this long: stop moving (a lost "stop" message must not run forever)
  DIRS: 8,
}

export function createGame(ids, now) {
  const n = Math.max(1, ids.length)
  const players = ids.map((id, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2
    const r0 = CFG.ZONE_START * 0.72
    return {
      id,
      i,
      x: CX + Math.cos(a) * r0,
      y: CY + Math.sin(a) * r0,
      fx: -Math.cos(a),
      fy: -Math.sin(a),
      dir: -1,
      hp: CFG.HP,
      alive: true,
      dashUntil: 0,
      coolUntil: 0,
      recoverUntil: 0,
      invulnUntil: 0,
      stunUntil: 0,
      lastHitBy: null,
      lastHitAt: 0,
      kx: 0,
      ky: 0,
      zoneAt: 0,
      lastIn: now,
      kills: 0,
    }
  })
  return { players, startAt: now + CFG.COUNTDOWN_MS, order: [], winner: null, over: false, fx: [], feed: [] }
}

export function setDir(g, i, dir, now) {
  const p = g.players[i]
  if (!p || !p.alive) return
  p.dir = dir >= 0 && dir < CFG.DIRS ? dir : -1
  p.lastIn = now
  if (p.dir >= 0 && now >= p.dashUntil) {
    const a = (p.dir / CFG.DIRS) * Math.PI * 2
    p.fx = Math.cos(a)
    p.fy = Math.sin(a)
  }
}

export function dash(g, i, now) {
  const p = g.players[i]
  if (!p || !p.alive || now < g.startAt || now < p.coolUntil) return false
  p.lastIn = now
  p.dashUntil = now + CFG.DASH_MS
  p.coolUntil = now + CFG.COOLDOWN_MS
  return true
}

export function zoneRadius(g, now) {
  const t = now - g.startAt - CFG.ZONE_HOLD_MS
  if (t <= 0) return CFG.ZONE_START
  const k = Math.min(1, t / CFG.ZONE_SHRINK_MS)
  return CFG.ZONE_START + (CFG.ZONE_END - CFG.ZONE_START) * k
}

function eliminate(g, p, by, now) {
  p.hp = 0
  p.alive = false
  p.dir = -1
  g.order.push(p.id)
  if (by && by !== p) by.kills += 1
  g.fx.push({ type: 'out', x: p.x, y: p.y, at: now })
  g.feed.push({ at: now, out: p.id, by: by && by !== p ? by.id : null })
}

export function step(g, dt, now) {
  if (g.over || now < g.startAt) return
  const alive = g.players.filter((p) => p.alive)

  for (const p of alive) {
    if (now - p.lastIn > CFG.IDLE_MS) p.dir = -1
    let vx = 0
    let vy = 0
    if (now < p.dashUntil) {
      vx = p.fx * CFG.DASH_SPEED
      vy = p.fy * CFG.DASH_SPEED
    } else if (p.dir >= 0) {
      const a = (p.dir / CFG.DIRS) * Math.PI * 2
      const sp = CFG.SPEED * (now < p.stunUntil ? 0.2 : now < p.recoverUntil ? 0.4 : 1)
      vx = Math.cos(a) * sp
      vy = Math.sin(a) * sp
    }
    p.x += (vx + p.kx) * dt
    p.y += (vy + p.ky) * dt
    const damp = Math.pow(0.0025, dt)
    p.kx *= damp
    p.ky *= damp
    p.x = Math.max(CFG.R, Math.min(W - CFG.R, p.x))
    p.y = Math.max(CFG.R, Math.min(H - CFG.R, p.y))
    if (p.dashUntil && now >= p.dashUntil) {
      p.dashUntil = 0
      p.recoverUntil = now + CFG.RECOVER_MS
    }
  }

  // dash hits
  for (const a of alive) {
    if (!a.alive || now >= a.dashUntil || !a.dashUntil) continue
    for (const b of alive) {
      if (b === a || !b.alive || now < b.invulnUntil) continue
      const dx = b.x - a.x
      const dy = b.y - a.y
      if (dx * dx + dy * dy > (CFG.R * 2) ** 2) continue
      b.kx = a.fx * CFG.KNOCK
      b.ky = a.fy * CFG.KNOCK
      b.invulnUntil = now + CFG.INVULN_MS
      b.stunUntil = now + CFG.STUN_MS
      b.dashUntil = 0
      b.lastHitBy = a
      b.lastHitAt = now
      g.fx.push({ type: 'hit', x: b.x, y: b.y, at: now })
      a.dashUntil = 0
      a.recoverUntil = now + CFG.RECOVER_MS
      break
    }
  }

  // bodies do not overlap
  for (let i = 0; i < alive.length; i += 1) {
    for (let j = i + 1; j < alive.length; j += 1) {
      const a = alive[i]
      const b = alive[j]
      if (!a.alive || !b.alive) continue
      const dx = b.x - a.x
      const dy = b.y - a.y
      const d = Math.hypot(dx, dy) || 0.001
      const overlap = CFG.R * 2 - d
      if (overlap > 0) {
        const ux = dx / d
        const uy = dy / d
        a.x -= (ux * overlap) / 2
        a.y -= (uy * overlap) / 2
        b.x += (ux * overlap) / 2
        b.y += (uy * overlap) / 2
      }
    }
  }

  // the circle
  const zr = zoneRadius(g, now)
  for (const p of alive) {
    if (!p.alive) continue
    const out = Math.hypot(p.x - CX, p.y - CY) > zr
    if (!out) p.zoneAt = 0
    else if (!p.zoneAt) p.zoneAt = now + CFG.ZONE_TICK_MS
    else if (now >= p.zoneAt) {
      eliminate(g, p, now - p.lastHitAt < CFG.CREDIT_MS ? p.lastHitBy : null, now)
    }
  }

  const left = g.players.filter((p) => p.alive)
  if (left.length <= 1) {
    g.over = true
    g.winner = left[0]?.id ?? g.order[g.order.length - 1] ?? null
  }
  if (g.fx.length > 40) g.fx.splice(0, g.fx.length - 40)
  if (g.feed.length > 8) g.feed.splice(0, g.feed.length - 8)
}
