// Fotoğraf: take a photo, it lands in the shared party archive.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParty, api, serverNow } from '../../lib/store.js'
import { photoUrl } from '../../lib/supabase.js'
import { Screen, Button, Chip, Avatar, Sheet, Empty, Spinner, toast, haptic } from '../../ui/index.jsx'
import Lightbox from './Lightbox.jsx'
import SaveAll from '../feed/SaveAll.jsx'
import { CAPTION_MAX, ago, archiveStats, buildGrid, friendlyError, heroRatio, tileRatio } from './logic.js'
import {
  HOLD_MS,
  addFiles,
  armHold,
  attachScreen,
  discardUpload,
  forgetPreview,
  pauseHold,
  releaseHold,
  retryFailed,
  retryUpload,
  setCaption,
  uploadCounts,
  useUploads,
} from './uploads.js'
import './photos.css'

const ROW_HEIGHT = 112 // px a tile is tall before its row is stretched to the full width
const CAMERA_ID = 'ph-camera-input'

function cx(...parts) {
  return parts.filter(Boolean).join(' ')
}

/** Home tile: how many photos, and who shot the last one. */
export function tile(party) {
  const photos = party?.photos || []
  const { failed, busy } = uploadCounts()
  if (failed) return { badge: photos.length || undefined, subtitle: `${failed} fotoğraf gitmedi, dokun`, highlight: true }
  if (busy) return { badge: photos.length || undefined, subtitle: 'Fotoğrafın gidiyor…' }
  if (!photos.length) return { subtitle: 'İlk fotoğrafı sen çek' }
  const last = photos[0]
  const name = party.playersById?.[last.player_id]?.name || 'Biri'
  return { badge: photos.length, subtitle: `Son: ${name} · ${ago(last.created_at, serverNow())}` }
}

/** The server clock, read fresh on every render, with a slow tick so "5 dk önce" keeps moving. */
function useNow(everyMs = 20000) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), everyMs)
    return () => window.clearInterval(timer)
  }, [everyMs])
  return serverNow()
}

// ---------------------------------------------------------------- one cell of the grid

const Tile = memo(function Tile({ cell, hero, author, when, onOpen, onStuck }) {
  const { item, photo } = cell
  const src = cell.local || (photo ? photoUrl(photo.path) : null)
  const [shown, setShown] = useState(false)
  const [broken, setBroken] = useState(false)
  const [attempt, setAttempt] = useState(0)

  const ratio = hero ? heroRatio(cell.w, cell.h) : tileRatio(cell.w, cell.h)
  const style = hero
    ? { aspectRatio: ratio }
    : { aspectRatio: ratio, flexGrow: Math.round(ratio * 100), flexBasis: Math.round(ratio * ROW_HEIGHT) }

  const status = item?.status
  const failed = status === 'failed'
  const busy = !!item && !failed
  const name = author?.name || 'Biri'

  const onClick = () => {
    if (item) {
      if (failed) onStuck(item.localId)
      return
    }
    if (broken) {
      setBroken(false)
      setAttempt((n) => n + 1)
      return
    }
    onOpen(photo.id)
  }

  let label = `${name} çekti, büyüt`
  if (failed) label = 'Gönderilemedi, tekrar dene'
  else if (busy) label = 'Fotoğraf gönderiliyor'
  else if (broken) label = 'Yüklenemedi, tekrar dene'

  // A div, not a <button>: every browser sizes a div from aspect-ratio, which is what keeps the
  // grid from jumping while pictures load.
  return (
    <div
      role="button"
      tabIndex={0}
      className={cx('ph-tile', hero && 'ph-tile--hero', busy && 'ph-tile--busy', failed && 'ph-tile--failed')}
      style={style}
      aria-label={label}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        onClick()
      }}
    >
      {src && !broken && (
        <img
          key={`${src}#${attempt}`}
          className={cx('ph-tile__img', shown && 'ph-tile__img--in')}
          src={src}
          alt={photo?.caption || ''}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setShown(true)}
          onError={() => setBroken(true)}
        />
      )}

      {broken && <span className="ph-tile__state">↻</span>}

      {busy && (
        <span className="ph-tile__state">
          <Spinner />
          {hero && <span>{status === 'preparing' ? 'Hazırlanıyor' : 'Gönderiliyor'}</span>}
        </span>
      )}

      {failed && (
        <span className="ph-tile__state">
          <span className="ph-tile__retry">↻</span>
          <span>{hero ? 'Gitmedi · dokun, tekrar dene' : 'Gitmedi'}</span>
        </span>
      )}

      {hero && photo && (
        <>
          <Chip tone="glass" className="ph-tile__tag">
            Son kare
          </Chip>
          <span className="ph-tile__meta">
            <Avatar player={author} size={30} />
            <span className="ph-tile__by">
              <span className="ph-tile__name">
                {name} <span className="ph-tile__when">· {when}</span>
              </span>
              {photo.caption && <span className="ph-tile__caption">{photo.caption}</span>}
            </span>
          </span>
        </>
      )}
    </div>
  )
}, sameTile)

// The grid is rebuilt on every queue change (each keystroke of a caption): only repaint a tile
// when something it shows has changed.
function sameTile(a, b) {
  return (
    a.cell.key === b.cell.key &&
    a.cell.item === b.cell.item &&
    a.cell.photo === b.cell.photo &&
    a.cell.local === b.cell.local &&
    a.hero === b.hero &&
    a.author === b.author &&
    a.when === b.when &&
    a.onOpen === b.onOpen &&
    a.onStuck === b.onStuck
  )
}

// ---------------------------------------------------------------- caption bar

/** Shown for a few seconds after a single photo: type a note or ignore it, the photo goes either way. */
function CaptionBar({ item }) {
  const id = item.localId

  // Touching anything else means "no note, thanks": send it now instead of running out the clock.
  useEffect(() => {
    const onDown = (e) => {
      if (!e.target?.closest?.('.ph-cap')) releaseHold(id)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [id])

  return (
    <form
      className="ph-cap"
      onSubmit={(e) => {
        e.preventDefault()
        releaseHold(id)
      }}
    >
      <span className="ph-cap__thumb">{item.url ? <img src={item.url} alt="" /> : <Spinner />}</span>
      <input
        className="ph-cap__input"
        value={item.caption}
        maxLength={CAPTION_MAX}
        placeholder="Not ekle (istersen)"
        aria-label="Fotoğrafa not ekle"
        enterKeyHint="send"
        autoComplete="off"
        autoCorrect="on"
        onChange={(e) => setCaption(id, e.target.value)}
        onFocus={() => pauseHold(id)}
        onBlur={() => armHold(id)}
      />
      <button type="submit" className="ph-cap__send">
        Gönder
      </button>
      {!item.holdPaused && (
        <span key={item.holdSeq} className="ph-cap__timer" style={{ animationDuration: `${HOLD_MS}ms` }} />
      )}
    </form>
  )
}

// ---------------------------------------------------------------- the screen

export default function PhotosScreen() {
  const { ready, status, me, photos, playersById, isHost } = useParty()
  const uploads = useUploads()
  const now = useNow()

  const [openId, setOpenId] = useState(null) // photo in the lightbox
  const [stuckId, setStuckId] = useState(null) // failed upload whose sheet is open
  const [confirmId, setConfirmId] = useState(null) // photo waiting for "really delete?"
  const [deleting, setDeleting] = useState(false)
  const backing = useRef(false)
  const lastIndex = useRef(0)

  useEffect(() => attachScreen(), [])

  const cells = useMemo(() => buildGrid(photos, uploads.items, uploads.previews), [photos, uploads])
  const stats = useMemo(() => archiveStats(photos), [photos])

  // The lightbox owns one history entry, so the phone's back button/gesture closes the photo
  // instead of leaving the screen. Same URL: the router never notices.
  const openPhoto = useCallback((id) => {
    setOpenId(id)
    if (backing.current) return
    try {
      const state = window.history.state
      if (!state?.phLightbox) {
        window.history.pushState({ ...(state && typeof state === 'object' ? state : {}), phLightbox: true }, '')
      }
    } catch {
      /* history is not available: the ✕ still works */
    }
  }, [])

  const closePhoto = useCallback(() => {
    setOpenId(null)
    setConfirmId(null)
    if (!backing.current && window.history.state?.phLightbox) {
      backing.current = true
      window.history.back()
    }
  }, [])

  useEffect(() => {
    const onPop = () => {
      backing.current = false
      setOpenId(null)
      setConfirmId(null)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // The open photo can vanish (deleted here or on another phone): slide to its neighbour.
  const openIndex = openId == null ? -1 : photos.findIndex((p) => p.id === openId)
  useEffect(() => {
    if (openId == null) return
    if (openIndex >= 0) {
      lastIndex.current = openIndex
      return
    }
    const fallback = photos[Math.min(lastIndex.current, photos.length - 1)]
    if (fallback) setOpenId(fallback.id)
    else closePhoto()
  }, [openId, openIndex, photos, closePhoto])

  const srcOf = useCallback(
    (photo) => uploads.previews.get(photo.id)?.url || photoUrl(photo.path),
    [uploads.previews],
  )

  const onPick = (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = '' // so choosing the same photo twice still fires
    if (!files.length) return
    if (addFiles(files, { askCaption: true })) {
      haptic()
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const removePhoto = async () => {
    const id = confirmId
    if (id == null || deleting) return
    setDeleting(true)
    try {
      await api.deletePhoto(id)
      forgetPreview(id)
      setConfirmId(null)
      toast('Fotoğraf silindi')
    } catch (err) {
      toast(`Silinemedi: ${friendlyError(err)}`, { tone: 'error' })
    } finally {
      setDeleting(false)
    }
  }

  if (!ready) {
    return (
      <Screen title="Parti galerisi">
        {status === 'error' ? (
          <Empty icon="📡" title="Arşive ulaşamadık">
            <p>Bağlantını kontrol et, sonra tekrar dene.</p>
            <Button variant="secondary" className="ph-gap" onClick={() => api.refresh()}>
              Tekrar dene
            </Button>
          </Empty>
        ) : status === 'not_found' ? (
          <Empty icon="🔎" title="Parti bulunamadı">
            QR kodu tekrar okut.
          </Empty>
        ) : (
          <div className="ph-loading">
            <Spinner />
            <span className="t-small t-muted">Arşiv açılıyor</span>
          </div>
        )}
      </Screen>
    )
  }

  const held = uploads.items.find((i) => i.hold) || null
  const failedItems = uploads.items.filter((i) => i.status === 'failed')
  const stuck = failedItems.find((i) => i.localId === stuckId) || null
  const open = openIndex >= 0 ? photos[openIndex] : null
  const canDelete = !!open && (isHost || (!!me && open.player_id === me.id))
  const subtitle = stats.count
    ? `${stats.count} kare${stats.people ? ` · ${stats.people} kişi` : ''}`
    : 'Ortak arşiv'

  const dock = (
    <div className="ph-dock">
      {held && <CaptionBar item={held} />}
      {!me && <p className="t-small t-muted t-center">Fotoğraf eklemek için önce partiye katıl.</p>}
      <div className="ph-dock__row">
        <label className={cx('kn-btn kn-btn--lg ph-shoot', !me && 'ph-off')}>
          <input
            id={CAMERA_ID}
            className="ph-file"
            type="file"
            accept="image/*"
            capture="environment"
            disabled={!me}
            onChange={onPick}
          />
          <span aria-hidden="true">📸</span>
          Fotoğraf çek
        </label>
        <label className={cx('kn-btn kn-btn--lg kn-btn--secondary ph-pick', !me && 'ph-off')}>
          <input className="ph-file" type="file" accept="image/*" multiple disabled={!me} onChange={onPick} />
          Galeri
        </label>
      </div>
    </div>
  )

  return (
    <Screen title="Parti galerisi" subtitle={subtitle} footer={dock} right={<SaveAll photos={photos} />}>
      {cells.length === 0 ? (
        <label htmlFor={me ? CAMERA_ID : undefined} className="kn-card kn-card--aurora ph-first">
          <span className="ph-first__icon" aria-hidden="true">
            📸
          </span>
          <span className="t-display">Gecenin ilk karesi senden</span>
          <span className="ph-first__text">
            Çektiğin her fotoğraf herkesin ortak arşivine düşer. Gece bitince hepsi Wrapped&apos;da.
          </span>
        </label>
      ) : (
        <>
          <div className="ph-stats">
            <div>
              <div className="t-display t-num">{stats.count}</div>
              <div className="t-small t-muted">
                {stats.count === 0 ? 'ilk kare yolda' : stats.people > 1 ? `kare, ${stats.people} kişiden` : 'kare'}
              </div>
            </div>
            <div className="ph-stack" aria-hidden="true">
              {stats.recent.map((id) => (
                <Avatar key={id} player={playersById[id]} size={34} />
              ))}
            </div>
          </div>

          {failedItems.length > 0 && (
            <button type="button" className="ph-alert" onClick={retryFailed}>
              <span>
                {failedItems.length === 1 ? '1 fotoğraf gitmedi' : `${failedItems.length} fotoğraf gitmedi`}
              </span>
              <span className="ph-alert__act">Tekrar dene</span>
            </button>
          )}

          <div className="ph-grid">
            {cells.map((cell, i) => {
              const author = cell.photo ? playersById[cell.photo.player_id] : me
              return (
                <Tile
                  key={cell.key}
                  cell={cell}
                  hero={i === 0}
                  author={author}
                  when={i === 0 && cell.photo ? ago(cell.photo.created_at, now) : ''}
                  onOpen={openPhoto}
                  onStuck={setStuckId}
                />
              )
            })}
          </div>
        </>
      )}

      {open && (
        <Lightbox
          photos={photos}
          index={openIndex}
          srcOf={srcOf}
          playersById={playersById}
          now={now}
          canDelete={canDelete}
          onGo={setOpenId}
          onClose={closePhoto}
          onDelete={setConfirmId}
        />
      )}

      <Sheet open={confirmId != null} onClose={() => !deleting && setConfirmId(null)} title="Bu fotoğraf silinsin mi?">
        <div className="ph-sheet">
          <p className="t-muted">Herkesin arşivinden kalkar ve geri gelmez.</p>
          <Button variant="danger" block loading={deleting} onClick={removePhoto}>
            Sil
          </Button>
          <Button variant="ghost" block disabled={deleting} onClick={() => setConfirmId(null)}>
            Vazgeç
          </Button>
        </div>
      </Sheet>

      <Sheet open={!!stuck} onClose={() => setStuckId(null)} title="Fotoğraf gitmedi">
        <div className="ph-sheet">
          <p className="t-muted">
            Fotoğraf telefonunda duruyor, kaybolmadı. Bağlantın toparlanınca tekrar dene.
            {stuck?.error ? ` (${stuck.error})` : ''}
          </p>
          <Button
            block
            onClick={() => {
              retryUpload(stuckId)
              setStuckId(null)
            }}
          >
            Tekrar dene
          </Button>
          <Button
            variant="ghost"
            block
            onClick={() => {
              discardUpload(stuckId)
              setStuckId(null)
            }}
          >
            Vazgeç, sil
          </Button>
        </div>
      </Sheet>
    </Screen>
  )
}
