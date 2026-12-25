// Shared UI building blocks. Every screen is built from these so the app reads as one product.
import { useEffect, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { navigate } from '../lib/router.js'
import './ui.css'

function cx(...parts) {
  return parts.filter(Boolean).join(' ')
}

/** Page frame: sticky header with a back button, scrolling body, optional sticky footer. */
export function Screen({ title, subtitle, onBack, back = true, right, footer, children, className }) {
  return (
    <div className={cx('kn-screen', className)}>
      <header className="kn-screen__head">
        {back && (
          <button className="kn-screen__back" aria-label="Geri" onClick={onBack || (() => navigate('home'))}>
            ‹
          </button>
        )}
        <div className="kn-screen__titles">
          {title && <div className="kn-screen__title">{title}</div>}
          {subtitle && <div className="kn-screen__subtitle">{subtitle}</div>}
        </div>
        {right}
      </header>
      <main className="kn-screen__body">{children}</main>
      {footer && <footer className="kn-screen__foot">{footer}</footer>}
    </div>
  )
}

/** variant: primary | secondary | ghost | pine | berry | gold | danger.  size: sm | md | lg. */
export function Button({ variant = 'primary', size = 'md', block, loading, disabled, children, className, ...rest }) {
  return (
    <button
      className={cx(
        'kn-btn',
        variant !== 'primary' && `kn-btn--${variant}`,
        size !== 'md' && `kn-btn--${size}`,
        block && 'kn-btn--block',
        className,
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <span className="kn-spinner" /> : children}
    </button>
  )
}

/** tone: default | flat | pine | berry | gold | frost | night | aurora */
export function Card({ tone, as: Tag = 'div', className, children, ...rest }) {
  return (
    <Tag className={cx('kn-card', tone && `kn-card--${tone}`, className)} {...rest}>
      {children}
    </Tag>
  )
}

/** tone: default | pine | berry | gold | frost | glass */
export function Chip({ tone, children, className }) {
  return <span className={cx('kn-chip', tone && `kn-chip--${tone}`, className)}>{children}</span>
}

/** A player's emoji on their team colour. Pass `online` to show the green dot. */
export function Avatar({ player, size = 44, online, className }) {
  return (
    <span
      className={cx('kn-avatar', player?.team && `kn-avatar--${player.team}`, className)}
      style={{ '--size': `${size}px` }}
      aria-hidden="true"
    >
      {player?.emoji || '🎄'}
      {online && <span className="kn-avatar__dot" />}
    </span>
  )
}

/**
 * Grid of players to choose from.
 * Single: value = id | null, onChange(id).  Multiple: value = id[], onChange(id[]).
 */
export function PlayerPicker({ players, value, onChange, multiple = false, exclude = [] }) {
  const list = players.filter((p) => !exclude.includes(p.id))
  const selected = multiple ? value || [] : value ? [value] : []
  const toggle = (id) => {
    if (!multiple) return onChange(id === value ? null : id)
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  }
  if (!list.length) return <p className="t-muted t-small">Seçecek kimse yok.</p>
  return (
    <div className="kn-picker">
      {list.map((p) => (
        <button
          key={p.id}
          type="button"
          className="kn-picker__item"
          aria-pressed={selected.includes(p.id)}
          onClick={() => toggle(p.id)}
        >
          <Avatar player={p} size={48} />
          <span className="kn-picker__name">{p.name}</span>
        </button>
      ))}
    </div>
  )
}

/** options: [{ value, label }] */
export function Segment({ options, value, onChange }) {
  return (
    <div className="kn-segment" role="group">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="kn-segment__item"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Bottom sheet. Rendered in a portal, so it can be used from anywhere. */
export function Sheet({ open, onClose, title, children }) {
  useEffect(() => {
    if (!open) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])
  if (!open) return null
  return createPortal(
    <div className="kn-sheet" role="dialog" aria-modal="true">
      <div className="kn-sheet__scrim" onClick={onClose} />
      <div className="kn-sheet__panel">
        <div className="kn-sheet__grip" />
        {title && <div className="kn-sheet__title">{title}</div>}
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function Empty({ icon = '✨', title, children }) {
  return (
    <div className="kn-empty">
      <div className="kn-empty__icon">{icon}</div>
      {title && <div className="kn-empty__title">{title}</div>}
      {children && <div className="t-small">{children}</div>}
    </div>
  )
}

export function Spinner() {
  return <span className="kn-spinner" />
}

// ---------------------------------------------------------------- toasts

let toasts = []
const toastListeners = new Set()
let toastId = 0

/** toast('Kaydedildi')  |  toast('Olmadı', { tone: 'error' })  |  tone: default | success | error */
export function toast(message, { tone, ms = 2600 } = {}) {
  const id = (toastId += 1)
  toasts = [...toasts, { id, message, tone }].slice(-3)
  toastListeners.forEach((fn) => fn())
  window.setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id)
    toastListeners.forEach((fn) => fn())
  }, ms)
}

export function Toaster() {
  const list = useSyncExternalStore(
    (fn) => {
      toastListeners.add(fn)
      return () => toastListeners.delete(fn)
    },
    () => toasts,
  )
  return (
    <div className="kn-toasts" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={cx('kn-toast', t.tone && `kn-toast--${t.tone}`)}>
          {t.message}
        </div>
      ))}
    </div>
  )
}

/** Short vibration where the phone supports it (Android; iOS ignores it). */
export function haptic(pattern = 12) {
  try {
    navigator.vibrate?.(pattern)
  } catch {
    /* not supported */
  }
}

// ---------------------------------------------------------------- confetti

/** Full-screen burst of Christmas-coloured confetti. Safe to call from anywhere. */
export function celebrate({ count = 90 } = {}) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const canvas = document.createElement('canvas')
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = window.innerWidth
  const h = window.innerHeight
  canvas.width = w * dpr
  canvas.height = h * dpr
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    zIndex: '400',
  })
  document.body.appendChild(canvas)
  const ctx = canvas.getContext('2d')
  ctx.scale(dpr, dpr)
  const colors = ['#22b573', '#f0445a', '#f3c561', '#ffffff', '#8ec5ff']
  const bits = Array.from({ length: count }, () => ({
    x: w / 2 + (Math.random() - 0.5) * w * 0.3,
    y: h * 0.38,
    vx: (Math.random() - 0.5) * 16,
    vy: -Math.random() * 15 - 5,
    size: 5 + Math.random() * 6,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.4,
    color: colors[(Math.random() * colors.length) | 0],
  }))
  const start = performance.now()
  function frame(now) {
    const t = now - start
    ctx.clearRect(0, 0, w, h)
    for (const b of bits) {
      b.vy += 0.42
      b.vx *= 0.985
      b.x += b.vx
      b.y += b.vy
      b.rot += b.vr
      ctx.save()
      ctx.translate(b.x, b.y)
      ctx.rotate(b.rot)
      ctx.globalAlpha = Math.max(0, 1 - t / 2200)
      ctx.fillStyle = b.color
      ctx.fillRect(-b.size / 2, -b.size / 3, b.size, b.size * 0.66)
      ctx.restore()
    }
    if (t < 2200) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
}
