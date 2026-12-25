// The arena on the TV. This page owns the game: it listens to the phones, steps the simulation
// every frame, draws it, tells the phones their lives, and writes the result when one is left.
import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../../ui/index.jsx'
import { joinArena } from './net.js'
import { finishArena } from './logic.js'
import { CFG, CX, CY, H, W, createGame, dash, setDir, step, zoneRadius } from './sim.js'
import './arena.css'

const TEAM_COLOR = { guys: ['#1a2f7a', '#4676ea'], chicks: ['#7d0d27', '#d92b47'], joker: ['#8a5d0d', '#e2a93f'] }

function draw(ctx, g, now, view, playersById) {
  const { w, h, s, ox, oy } = view
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, w, h)
  ctx.setTransform(s, 0, 0, s, ox, oy)

  // floor outside the circle
  const zr = zoneRadius(g, now)
  ctx.fillStyle = 'rgba(217, 43, 71, 0.10)'
  ctx.fillRect(-2000, -2000, 6000, 6000)
  // the safe circle
  const grad = ctx.createRadialGradient(CX, CY, zr * 0.1, CX, CY, zr)
  grad.addColorStop(0, '#1b3a2c')
  grad.addColorStop(1, '#0e2219')
  ctx.beginPath()
  ctx.arc(CX, CY, zr, 0, Math.PI * 2)
  ctx.fillStyle = grad
  ctx.fill()
  const shrinking = now - g.startAt > CFG.ZONE_HOLD_MS && zr > CFG.ZONE_END + 1
  ctx.lineWidth = 8
  ctx.strokeStyle = shrinking ? `rgba(240, 68, 90, ${0.7 + 0.3 * Math.sin(now / 140)})` : 'rgba(243, 197, 97, 0.9)'
  ctx.stroke()

  // effects
  for (const f of g.fx) {
    const age = (now - f.at) / 600
    if (age > 1) continue
    ctx.globalAlpha = 1 - age
    if (f.type === 'hit') {
      ctx.beginPath()
      ctx.arc(f.x, f.y, 30 + age * 70, 0, Math.PI * 2)
      ctx.lineWidth = 10 * (1 - age)
      ctx.strokeStyle = '#ffffff'
      ctx.stroke()
    } else {
      ctx.font = `${70 + age * 60}px serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('💥', f.x, f.y)
    }
    ctx.globalAlpha = 1
  }

  for (const p of g.players) {
    if (!p.alive) continue
    const info = playersById[p.id] || {}
    const [c1, c2] = TEAM_COLOR[info.team] || TEAM_COLOR.joker
    const dashing = now < p.dashUntil
    const blink = now < p.stunUntil && Math.floor(now / 70) % 2 === 0
    const out = p.zoneAt > 0

    if (dashing) {
      ctx.globalAlpha = 0.35
      for (let k = 1; k <= 3; k += 1) {
        ctx.beginPath()
        ctx.arc(p.x - p.fx * k * 26, p.y - p.fy * k * 26, CFG.R - k * 4, 0, Math.PI * 2)
        ctx.fillStyle = c2
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    ctx.globalAlpha = blink ? 0.35 : 1
    // facing pointer
    ctx.beginPath()
    ctx.moveTo(p.x + p.fx * (CFG.R + 20), p.y + p.fy * (CFG.R + 20))
    ctx.lineTo(p.x + p.fx * CFG.R - p.fy * 12, p.y + p.fy * CFG.R + p.fx * 12)
    ctx.lineTo(p.x + p.fx * CFG.R + p.fy * 12, p.y + p.fy * CFG.R - p.fx * 12)
    ctx.closePath()
    ctx.fillStyle = '#fff'
    ctx.fill()
    // body
    const body = ctx.createLinearGradient(p.x - CFG.R, p.y - CFG.R, p.x + CFG.R, p.y + CFG.R)
    body.addColorStop(0, c1)
    body.addColorStop(1, c2)
    ctx.beginPath()
    ctx.arc(p.x, p.y, CFG.R, 0, Math.PI * 2)
    ctx.fillStyle = body
    ctx.fill()
    ctx.lineWidth = 4
    ctx.strokeStyle = out ? '#f0445a' : dashing ? '#fff' : 'rgba(255,255,255,0.85)'
    ctx.stroke()
    ctx.font = '36px serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(info.emoji || '🎄', p.x, p.y + 2)
    // name
    ctx.font = '700 22px Inter, -apple-system, sans-serif'
    ctx.fillStyle = '#fff'
    ctx.textBaseline = 'top'
    ctx.fillText(info.name || '', p.x, p.y + CFG.R + 6)
    ctx.globalAlpha = 1
  }
}

export default function ArenaStage({ party, arena }) {
  const { playersById, code } = party
  const canvas = useRef(null)
  const game = useRef(null) // { gid, g, reported }
  const people = useRef(playersById)
  people.current = playersById
  const [hud, setHud] = useState({ count: 0, list: [], phase: 'wait', left: 0, winner: null })

  // (re)start the simulation when a new game id shows up
  useEffect(() => {
    if (arena.status !== 'playing' || !arena.gameId) return
    if (game.current?.gid === arena.gameId) return
    game.current = { gid: arena.gameId, g: createGame(arena.roster, performance.now()), reported: false }
  }, [arena.status, arena.gameId, arena.roster])

  useEffect(() => {
    const link = joinArena(code, {
      in: (p) => {
        const cur = game.current
        if (cur && p.g === cur.gid) setDir(cur.g, p.r, p.a, performance.now())
      },
      hit: (p) => {
        const cur = game.current
        if (cur && p.g === cur.gid) dash(cur.g, p.r, performance.now())
      },
    })

    const el = canvas.current
    const ctx = el.getContext('2d')
    const view = { w: 0, h: 0, s: 1, ox: 0, oy: 0 }
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const rect = el.getBoundingClientRect()
      el.width = rect.width * dpr
      el.height = rect.height * dpr
      view.w = el.width
      view.h = el.height
      view.s = Math.min(el.width / W, el.height / H)
      view.ox = (el.width - W * view.s) / 2
      view.oy = (el.height - H * view.s) / 2
    }
    resize()
    window.addEventListener('resize', resize)

    let raf = 0
    let last = performance.now()
    let lastSend = 0
    let lastHud = 0
    function frame(now) {
      raf = requestAnimationFrame(frame)
      const cur = game.current
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (!cur) return
      const g = cur.g
      step(g, dt, now)
      draw(ctx, g, now, view, people.current)

      if (now - lastSend > 350) {
        lastSend = now
        link.send('st', {
          g: cur.gid,
          hp: g.players.map((p) => p.hp),
          go: now >= g.startAt ? 1 : 0,
          over: g.over ? 1 : 0,
        })
      }
      if (now - lastHud > 200) {
        lastHud = now
        setHud({
          count: g.players.filter((p) => p.alive).length,
          list: g.players.map((p) => ({ id: p.id, hp: p.hp, alive: p.alive, kills: p.kills })),
          phase: g.over ? 'over' : now < g.startAt ? 'count' : 'fight',
          left: Math.max(0, Math.ceil((g.startAt - now) / 1000)),
          winner: g.winner,
        })
      }
      if (g.over && !cur.reported) {
        cur.reported = true
        finishArena(cur.gid, g.winner, g.order).catch(() => {
          cur.reported = false
        })
      }
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      link.close()
    }
  }, [code])

  const winnerId = hud.phase === 'over' ? hud.winner : arena.status === 'done' ? arena.winner : null
  const winner = winnerId ? playersById[winnerId] : null
  const sorted = [...hud.list].sort((a, b) => Number(b.alive) - Number(a.alive) || b.hp - a.hp)

  return (
    <div className="ar-stage">
      <canvas ref={canvas} className="ar-stage__canvas" />

      <div className="ar-stage__top">
        <span className="ar-stage__brand">⚔️ Arena</span>
        <span className="ar-stage__count">Kalan {hud.count}</span>
      </div>

      <div className="ar-stage__side">
        {sorted.map((p) => (
          <div key={p.id} className={`ar-row${p.alive ? '' : ' ar-row--out'}`}>
            <Avatar player={playersById[p.id]} size={30} />
            <span className="ar-row__name">{playersById[p.id]?.name || 'Biri'}</span>
            <span className="ar-row__hp">{p.alive ? (p.kills ? `💥 ${p.kills}` : '') : '💀'}</span>
          </div>
        ))}
      </div>

      {hud.phase === 'count' && (
        <div className="ar-stage__center" key={hud.left}>
          <div className="ar-stage__big">{hud.left > 0 ? hud.left : 'SAVAŞ'}</div>
          <div className="ar-stage__hint">VUR ile rakibini it. Çemberden düşen elenir.</div>
        </div>
      )}

      {winner && (
        <div className="ar-stage__center ar-stage__center--win">
          <div className="ar-stage__hint">Arenanın galibi</div>
          <Avatar player={winner} size={160} className="ar-stage__winner" />
          <div className="ar-stage__big">{winner.name}</div>
        </div>
      )}
    </div>
  )
}
