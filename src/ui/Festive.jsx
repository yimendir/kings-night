// Global Christmas layer: snow falling over every screen and Santa's sleigh flying past now and then.
// Purely decorative: never takes taps, pauses when the tab is hidden, off for reduced-motion users.
import { useEffect, useRef } from 'react'
import './festive.css'

export function Snow({ count = 54 }) {
  const ref = useRef(null)

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    let w = 0
    let h = 0
    let raf = 0
    let last = performance.now()
    const dpr = Math.min(window.devicePixelRatio || 1, 2)

    function resize() {
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()

    const flakes = Array.from({ length: count }, () => spawn(true))
    function spawn(anywhere) {
      const depth = Math.random() // 0 far, 1 near
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : -10,
        r: 0.7 + depth * 2.1,
        vy: 18 + depth * 46,
        sway: 8 + Math.random() * 22,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.18 + depth * 0.5,
      }
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = '#fff'
      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i]
        f.y += f.vy * dt
        f.phase += dt * 0.9
        const x = f.x + Math.sin(f.phase) * f.sway
        if (f.y > h + 10) flakes[i] = spawn(false)
        ctx.globalAlpha = f.alpha
        ctx.beginPath()
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
      }
      raf = requestAnimationFrame(frame)
    }

    function start() {
      cancelAnimationFrame(raf)
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
    function onVisibility() {
      if (document.hidden) cancelAnimationFrame(raf)
      else start()
    }
    start()
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [count])

  return <canvas ref={ref} className="fx-snow" aria-hidden="true" />
}

/** Santa and his reindeer crossing the top of the screen every so often. */
export function Sleigh() {
  return (
    <div className="fx-sleigh" aria-hidden="true">
      <span className="fx-sleigh__team">
        <span className="fx-sleigh__deer">🦌</span>
        <span className="fx-sleigh__deer">🦌</span>
        <span className="fx-sleigh__deer">🦌</span>
        <span className="fx-sleigh__rope" />
        <span className="fx-sleigh__santa">🎅</span>
        <span className="fx-sleigh__sled">🛷</span>
      </span>
    </div>
  )
}

export default function Festive() {
  return (
    <>
      <Snow />
      <Sleigh />
    </>
  )
}
