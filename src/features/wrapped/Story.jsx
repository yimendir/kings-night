// The story player: full-screen slides, progress segments, tap left/right, hold to pause.
//   tap right two thirds -> next        tap left third -> previous
//   hold                 -> pause       swipe down     -> close        ✕ -> close
//   keyboard: ← → space, Esc
import { useCallback, useEffect, useRef, useState } from 'react'
import { photoUrl } from '../../lib/supabase.js'
import Slide from './slides.jsx'

const SLIDE_MS = 6000 // default; a slide can ask for longer with `ms`
const TONES = ['aurora', 'pine', 'berry', 'frost', 'gold', 'night', 'ink']
const preloaded = new Set()

function preload(slide) {
  for (const path of slide?.images || []) {
    if (preloaded.has(path)) continue
    preloaded.add(path)
    const img = new Image()
    img.decoding = 'async'
    img.src = photoUrl(path)
  }
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mq?.addEventListener) return undefined
    const onChange = () => setReduced(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return reduced
}

export default function Story({ slides, title, badge, onClose, onShare, onReplay, onSave }) {
  const count = slides.length
  const [index, setIndex] = useState(0)
  const [run, setRun] = useState(0) // bumped to restart the current slide's timer
  const [touched, setTouched] = useState(null) // which sticky slide (index:run) a finger has been on
  const reduced = useReducedMotion()
  const fillRef = useRef(null)
  const holdRef = useRef(false)
  const pressRef = useRef(null)

  const current = Math.min(index, count - 1)
  const slide = slides[current]
  const isLast = current >= count - 1
  const stamp = `${current}:${run}`
  const duration = slide.ms > 0 ? slide.ms : SLIDE_MS
  const auto = !!slide.auto && !reduced && !isLast && touched !== stamp

  const next = useCallback(() => {
    setIndex((i) => Math.min(Math.min(i, count - 1) + 1, count - 1))
  }, [count])
  const prev = useCallback(() => {
    setIndex((i) => Math.max(Math.min(i, count - 1) - 1, 0))
    setRun((n) => n + 1)
  }, [count])
  const restart = useCallback(() => {
    setIndex(0)
    setRun((n) => n + 1)
    onReplay?.()
  }, [onReplay])

  // Progress + gentle auto-advance. Time only runs while no finger is down and the page is visible.
  useEffect(() => {
    const fill = fillRef.current
    if (fill) fill.style.transform = `scaleX(${auto ? 0 : 1})`
    if (!auto) return undefined
    let raf = 0
    let elapsed = 0
    let last = performance.now()
    const tick = (now) => {
      const dt = Math.min(now - last, 100)
      last = now
      if (!holdRef.current && !document.hidden) elapsed += dt
      const p = Math.min(elapsed / duration, 1)
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${p})`
      if (p >= 1) {
        next()
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [current, run, auto, duration, next])

  // The next slides' photos are fetched while this one is on screen.
  useEffect(() => {
    preload(slides[current])
    preload(slides[current + 1])
    preload(slides[current + 2])
  }, [slides, current])

  // Nothing behind the story should scroll.
  useEffect(() => {
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = before
    }
  }, [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowRight' || e.key === ' ') next()
      else if (e.key === 'ArrowLeft') prev()
      else if (e.key === 'Escape') onClose()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [next, prev, onClose])

  const release = () => {
    holdRef.current = false
    pressRef.current = null
  }

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    holdRef.current = true
    pressRef.current = { x: e.clientX, y: e.clientY, t: performance.now() }
    // someone is reading or scrolling a list: stop its timer, they move on with a tap
    if (slide.sticky && e.target.closest?.('.wr-scroll')) setTouched(stamp)
  }

  const onPointerUp = (e) => {
    const press = pressRef.current
    release()
    if (!press) return
    if (e.target.closest?.('button, a, input, textarea')) return // real controls handle themselves
    const dx = e.clientX - press.x
    const dy = e.clientY - press.y
    const held = performance.now() - press.t
    if (dy > 110 && Math.abs(dx) < 90 && held < 700) {
      onClose()
      return
    }
    if (Math.hypot(dx, dy) > 14 || held > 450) return // a drag or a hold-to-pause, not a tap
    const box = e.currentTarget.getBoundingClientRect()
    if (e.clientX - box.left < box.width * 0.32) prev()
    else next()
  }

  return (
    <div className="wr-story" role="dialog" aria-modal="true" aria-label={`${title} Wrapped`}>
      <div
        className="wr-frame"
        data-tone={slide.tone}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={release}
        onPointerLeave={release}
        onContextMenu={(e) => e.preventDefault()}
      >
        {TONES.map((tone) => (
          <div key={tone} className={`wr-bg wr-paint--${tone}`} data-on={tone === slide.tone ? 'true' : undefined} />
        ))}
        <div className="wr-glow" />

        <Slide key={`${slide.key}:${run}`} slide={slide} onShare={onShare} onReplay={restart} onSave={onSave} />

        <div className="wr-chrome">
          <div className="wr-bars" aria-hidden="true">
            {slides.map((s, i) => (
              <span key={s.key} className="wr-bar">
                <span
                  className="wr-bar__fill"
                  ref={i === current ? fillRef : undefined}
                  style={i === current ? undefined : { transform: `scaleX(${i < current ? 1 : 0})` }}
                />
              </span>
            ))}
          </div>
          <div className="wr-top">
            <div className="wr-brand">
              <span className="wr-brand__name">{title}</span>
              {badge && <span className="wr-brand__badge">{badge}</span>}
            </div>
            <button type="button" className="wr-close" aria-label="Kapat" onClick={onClose}>
              ✕
            </button>
          </div>
        </div>

        <div className="wr-sr" aria-live="polite">
          {current + 1} / {count}
        </div>
      </div>
    </div>
  )
}
