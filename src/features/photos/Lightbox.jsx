// One photo, full screen. Swipe or tap the sides for the neighbours, swipe down or ✕ to leave.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Avatar, Spinner } from '../../ui/index.jsx'
import { ago } from './logic.js'
import { PhotoSocial } from '../feed/social.jsx'

const SWIPE_X = 56 // px sideways before a swipe counts
const SWIPE_Y = 96 // px down before it closes
const TAP_MOVE = 10
const TAP_MS = 400

function cx(...parts) {
  return parts.filter(Boolean).join(' ')
}

export default function Lightbox({ photos, index, srcOf, playersById, now, canDelete, onGo, onClose, onDelete }) {
  const photo = photos[index]
  const newer = photos[index - 1] || null
  const older = photos[index + 1] || null

  const [drag, setDrag] = useState(null) // { x, y } while a finger is down
  const [bare, setBare] = useState(false) // tap the middle: just the picture
  const [enter, setEnter] = useState('') // which side the picture slides in from
  const [loadedId, setLoadedId] = useState(null)
  const [brokenId, setBrokenId] = useState(null)
  const gesture = useRef(null)

  const src = photo ? srcOf(photo) : null
  const newerSrc = newer ? srcOf(newer) : null
  const olderSrc = older ? srcOf(older) : null

  const go = (target, side) => {
    if (!target) return
    setEnter(side)
    setDrag(null)
    setBrokenId(null) // coming back to a photo is a fresh try
    onGo(target.id)
  }

  // The page behind must not scroll.
  // (A class, not the inline style: the Sheet saves and restores that one for itself.)
  useEffect(() => {
    document.body.classList.add('ph-lock')
    return () => document.body.classList.remove('ph-lock')
  }, [])

  // Warm up the neighbours so a swipe shows the picture at once.
  useEffect(() => {
    for (const url of [olderSrc, newerSrc]) {
      if (!url) continue
      const img = new Image()
      img.decoding = 'async'
      img.src = url
    }
  }, [olderSrc, newerSrc])

  // Keyboard, for whoever opens this on a laptop.
  const keys = useRef(null)
  useEffect(() => {
    keys.current = { older, newer, go, onClose }
  })
  useEffect(() => {
    const onKey = (e) => {
      const k = keys.current
      if (!k) return
      if (e.key === 'Escape') k.onClose()
      else if (e.key === 'ArrowRight') k.go(k.older, 'right')
      else if (e.key === 'ArrowLeft') k.go(k.newer, 'left')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onPointerDown = (e) => {
    if (gesture.current) return // a second finger: ignore it
    if (e.pointerType === 'mouse' && e.button !== 0) return
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), axis: null }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* not capturable: the handlers still fire while the finger stays on the stage */
    }
  }

  const onPointerMove = (e) => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (!g.axis) {
      if (Math.abs(dx) < TAP_MOVE && Math.abs(dy) < TAP_MOVE) return
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    }
    if (g.axis === 'x') {
      const wall = (dx < 0 && !older) || (dx > 0 && !newer)
      setDrag({ x: wall ? dx * 0.25 : dx, y: 0 })
    } else {
      setDrag({ x: 0, y: Math.max(0, dy) })
    }
  }

  const onPointerUp = (e) => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return
    gesture.current = null
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (!g.axis) {
      setDrag(null)
      if (Date.now() - g.t > TAP_MS) return
      const width = e.currentTarget.clientWidth || window.innerWidth
      const rel = (e.clientX - e.currentTarget.getBoundingClientRect().left) / width
      if (rel < 0.3) go(newer, 'left')
      else if (rel > 0.7) go(older, 'right')
      else setBare((v) => !v)
      return
    }
    if (g.axis === 'x') {
      if (dx <= -SWIPE_X && older) go(older, 'right')
      else if (dx >= SWIPE_X && newer) go(newer, 'left')
      else setDrag(null)
      return
    }
    if (dy >= SWIPE_Y) onClose()
    else setDrag(null)
  }

  const onPointerCancel = () => {
    gesture.current = null
    setDrag(null)
  }

  if (!photo) return null

  const x = drag?.x || 0
  const y = drag?.y || 0
  const pull = Math.min(1, y / 320)
  const author = playersById[photo.player_id]
  const loaded = loadedId === photo.id
  const broken = brokenId === photo.id

  return createPortal(
    <div className="ph-lb" role="dialog" aria-modal="true" aria-label="Fotoğraf">
      <div className="ph-lb__dim" style={{ opacity: 1 - pull * 0.6 }} />

      <div
        className="ph-lb__stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div
          className={cx('ph-lb__mover', drag && 'ph-lb__mover--drag')}
          style={{ transform: `translate3d(${x}px, ${y}px, 0) scale(${1 - pull * 0.12})` }}
        >
          {!loaded && !broken && (
            <span className="ph-lb__wait">
              <Spinner />
            </span>
          )}
          {broken ? (
            <div className="ph-lb__broken">
              <div className="ph-lb__broken-icon">🌫️</div>
              Fotoğraf yüklenemedi.
              <br />
              Bağlantın gelince tekrar aç.
            </div>
          ) : (
            <img
              key={photo.id}
              className={cx('ph-lb__img', enter && `ph-lb__img--${enter}`)}
              src={src}
              width={photo.w || undefined}
              height={photo.h || undefined}
              alt={photo.caption || `${author?.name || 'Biri'} çekti`}
              draggable={false}
              decoding="async"
              onLoad={() => setLoadedId(photo.id)}
              onError={() => setBrokenId(photo.id)}
            />
          )}
        </div>
      </div>

      <div className={cx('ph-lb__top', bare && 'ph-lb__chrome--off')}>
        <button type="button" className="ph-lb__btn" aria-label="Kapat" onClick={onClose}>
          ✕
        </button>
        <span className="ph-lb__count t-num">
          {index + 1} / {photos.length}
        </span>
        {canDelete ? (
          <button type="button" className="ph-lb__btn" aria-label="Fotoğrafı sil" onClick={() => onDelete(photo.id)}>
            🗑️
          </button>
        ) : (
          <span className="ph-lb__btn ph-lb__btn--ghost" aria-hidden="true" />
        )}
      </div>

      <div className={cx('ph-lb__info', bare && 'ph-lb__chrome--off')}>
        <div className="ph-lb__who">
          <Avatar player={author} size={36} />
          <div className="ph-lb__names">
            <div className="ph-lb__name">{author?.name || 'Biri'}</div>
            <div className="ph-lb__when">{ago(photo.created_at, now)}</div>
          </div>
        </div>
        {photo.caption && <p className="ph-lb__caption">{photo.caption}</p>}
        <PhotoSocial photoId={photo.id} />
      </div>
    </div>,
    document.body,
  )
}
