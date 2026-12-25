import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Card, toast } from '../../ui/index.jsx'
import { buildQr } from './qr.js'
import { copyText } from './hooks.js'

function QrSvg({ qr }) {
  return (
    <svg
      viewBox={`0 0 ${qr.box} ${qr.box}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="Partinin QR kodu"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width={qr.box} height={qr.box} fill="#fff" />
      <path d={qr.path} fill="#000" />
    </svg>
  )
}

/** Only the code, as big as the phone allows, on white. Tap anywhere to leave. */
function QrFullscreen({ qr, name, onClose }) {
  // the latest onClose, without re-running the effect below (and re-taking the wake lock) each render
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    // keep the screen awake while the phone is held up at the door (where the browser allows it)
    let lock = null
    let gone = false
    try {
      navigator.wakeLock
        ?.request('screen')
        .then((l) => {
          if (gone) l.release().catch(() => {})
          else lock = l
        })
        .catch(() => {})
    } catch {
      /* not supported */
    }

    const onKey = (e) => {
      if (e.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      gone = true
      document.body.style.overflow = prev
      lock?.release().catch(() => {})
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  return createPortal(
    <div
      className="hs-full"
      lang="tr"
      role="dialog"
      aria-modal="true"
      aria-label="QR kod, tam ekran"
      onClick={() => closeRef.current()}
    >
      <div className="hs-full__top">
        <div className="hs-full__name">{name}</div>
        <div className="hs-full__hint">Kamerayı aç, kodu okut</div>
      </div>
      <div className="hs-full__code">
        <QrSvg qr={qr} />
      </div>
      <div className="hs-full__leave">Kapatmak için ekrana dokun</div>
    </div>,
    document.body,
  )
}

/** Section 1: the QR at the door. Memoised: it only changes when the URL or the name does. */
export default memo(function QrCard({ url, name }) {
  const [full, setFull] = useState(false)
  const [copying, setCopying] = useState(false)
  const qr = useMemo(() => buildQr(url), [url])
  const pretty = url.replace(/^https?:\/\//, '')

  const copy = async () => {
    if (copying) return
    setCopying(true)
    const ok = await copyText(url)
    setCopying(false)
    if (ok) toast('Link kopyalandı', { tone: 'success' })
    else toast('Kopyalanamadı, linke basılı tut', { tone: 'error' })
  }

  return (
    <Card tone="pine" className="hs-door">
      <div className="hs-door__label">Kapıda okut</div>
      <div className="t-title hs-door__name">{name}</div>
      {qr ? (
        <button type="button" className="hs-qr" onClick={() => setFull(true)} aria-label="QR kodu tam ekran aç">
          <QrSvg qr={qr} />
        </button>
      ) : (
        <div className="hs-qr hs-qr--missing">QR oluşturulamadı. Linki kopyalayıp gönder.</div>
      )}
      <div className="hs-door__url">{pretty}</div>
      <div className="hs-actions">
        <Button className="hs-glass" loading={copying} onClick={copy}>
          Linki kopyala
        </Button>
        <Button disabled={!qr} onClick={() => setFull(true)}>
          Tam ekran
        </Button>
      </div>
      {full && qr && <QrFullscreen qr={qr} name={name} onClose={() => setFull(false)} />}
    </Card>
  )
})
