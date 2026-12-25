// Wrapped: the end-of-night recap.
//   locked -> a calm teaser with live, non-spoiling counters (the host can preview)
//   open   -> a full-screen story built from the party's events, missions, photos and quotes
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParty, getParty } from '../../lib/store.js'
import { navigate, partyUrl, useRoute } from '../../lib/router.js'
import { Screen, Button, Empty, Spinner, toast, haptic, celebrate } from '../../ui/index.jsx'
import { computeStats, buildSlides, fmt } from './stats.js'
import { makeWrappedCard } from './card.js'
import { saveBlob } from '../feed/save.js'
import Story from './Story.jsx'
import './wrapped.css'

function statsOf(party) {
  return computeStats({
    players: party.players,
    playersById: party.playersById,
    events: party.events,
    missions: party.missions,
    photos: party.photos,
    quotes: party.quotes,
    me: party.me,
    party: party.party,
    docs: party.docs,
  })
}

// Confetti once per "it just opened", even though both the screen and the overlay notice it.
let lastCheer = 0
function cheer() {
  const now = Date.now()
  if (now - lastCheer < 4000) return
  lastCheer = now
  celebrate()
  haptic([18, 50, 18])
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    /* older browsers and non-secure contexts: fall through */
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

async function share(name) {
  const url = `${partyUrl()}/wrapped`
  const payload = { title: `${name} · Wrapped`, text: `${name}: gecenin özeti 🎄`, url }
  if (navigator.share) {
    try {
      await navigator.share(payload)
      return
    } catch (err) {
      if (err?.name === 'AbortError') return // they closed the share sheet
    }
  }
  if (await copyText(url)) toast('Link kopyalandı', { tone: 'success' })
  else toast(url, { ms: 6000 })
}

// ---------------------------------------------------------------- open: the story

function Recap({ preview, onClose }) {
  // The slides are frozen while someone is watching, so a late photo cannot shuffle the story
  // under their thumb. "Baştan izle" picks up whatever arrived in the meantime.
  const [stats, setStats] = useState(() => statsOf(getParty()))
  const slides = useMemo(() => buildSlides(stats), [stats])
  const onShare = useCallback(() => share(stats.party.name), [stats])
  const onReplay = useCallback(() => setStats(statsOf(getParty())), [])
  const onSave = useCallback(async () => {
    try {
      await saveBlob(await makeWrappedCard(stats), 'wrapped.png', 'Wrapped kartın indirildi')
    } catch {
      toast('Kart hazırlanamadı, tekrar dene', { tone: 'error' })
    }
  }, [stats])
  return (
    <Story
      slides={slides}
      title={stats.party.name}
      badge={preview ? 'Önizleme' : null}
      onClose={onClose}
      onShare={onShare}
      onReplay={onReplay}
      onSave={onSave}
    />
  )
}

// ---------------------------------------------------------------- locked: the teaser

function Counter({ value, label }) {
  return (
    <div className="wr-count">
      <div key={value} className="wr-count__num t-num">
        {fmt(value)}
      </div>
      <div className="wr-count__label">{label}</div>
    </div>
  )
}

function Teaser({ party, onPreview }) {
  const { events, missions, photos, quotes } = party
  const totals = useMemo(
    () => computeStats({ events, missions, photos, quotes }).totals,
    [events, missions, photos, quotes],
  )
  return (
    <Screen title="Wrapped" subtitle="Gecenin özeti">
      <div className="wr-teaser wr-paint--aurora">
        <div className="wr-teaser__lock" aria-hidden="true">
          🎁
        </div>
        <div className="wr-teaser__body">
          <div className="wr-eyebrow">Kilitli</div>
          <h1 className="wr-teaser__title">Gece sonunda açılacak</h1>
          <p className="wr-teaser__text">
            Kim en çok içti, kim kimi buldu, gecenin sözleri ve herkese bir unvan. Hepsi en sonda.
          </p>
        </div>
      </div>

      <div className="t-label wr-section">Şu ana kadar</div>
      <div className="wr-counts">
        <Counter value={totals.cards} label="kart çekildi" />
        <Counter value={totals.photos} label="fotoğraf" />
        <Counter value={totals.quotes} label="söz yakalandı" />
        <Counter value={totals.missions} label="görev tamam" />
      </div>

      {party.isHost && (
        <div className="wr-hostbox">
          <div>
            <div className="t-h2">Host önizlemesi</div>
            <p className="t-small t-muted">Sadece sen görürsün. Herkese açmak için Host panelini kullan.</p>
          </div>
          <div className="wr-hostbox__actions">
            <Button variant="gold" onClick={onPreview}>
              Önizle
            </Button>
            <Button variant="secondary" onClick={() => navigate('host')}>
              Host paneli
            </Button>
          </div>
        </div>
      )}
    </Screen>
  )
}

// ---------------------------------------------------------------- screen

export default function WrappedScreen() {
  const party = useParty()
  const [preview, setPreview] = useState(false)
  const open = !!party.party?.wrapped_open
  const wasOpen = useRef(null)

  // The host flipped the switch while this phone was looking at the teaser.
  useEffect(() => {
    if (!party.ready) return
    if (wasOpen.current === false && open) cheer()
    wasOpen.current = open
  }, [party.ready, open])

  if (!party.party) {
    if (party.status === 'not_found' || party.status === 'error') {
      return (
        <Screen title="Wrapped">
          <Empty icon="🎄" title="Bu parti bulunamadı">
            Linki kontrol edip tekrar dene.
          </Empty>
        </Screen>
      )
    }
    return (
      <Screen title="Wrapped">
        <div className="wr-loading">
          <Spinner />
        </div>
      </Screen>
    )
  }

  if (open) return <Recap preview={false} onClose={() => navigate('home')} />
  if (preview && party.isHost) return <Recap preview onClose={() => setPreview(false)} />
  return <Teaser party={party} onPreview={() => setPreview(true)} />
}

// ---------------------------------------------------------------- overlay: "it's open" moment

/** Mounted on every screen: when the host opens Wrapped, everyone with the app open gets the news. */
export function Overlay() {
  const { ready, party } = useParty()
  const { route } = useRoute()
  const open = !!party?.wrapped_open
  const [seen, setSeen] = useState(null) // the switch as this phone last saw it (null until loaded)
  const [show, setShow] = useState(false)
  const [flips, setFlips] = useState(0)

  // Adjust state while rendering when the switch changes: a locked -> open flip is the moment.
  if (ready && seen !== open) {
    setSeen(open)
    if (seen === false && open) {
      setFlips(flips + 1)
      setShow(route !== 'wrapped')
    } else if (!open) {
      setShow(false)
    }
  }

  useEffect(() => {
    if (flips > 0) cheer()
  }, [flips])

  if (!show || route === 'wrapped') return null
  return (
    <div className="wr-moment" role="dialog" aria-modal="true" aria-label="Wrapped açıldı">
      <div className="wr-moment__panel wr-paint--aurora">
        <div className="wr-glow" />
        <div className="wr-moment__body">
          <div className="wr-moment__emoji" aria-hidden="true">
            🎁
          </div>
          <div className="wr-eyebrow">{party?.name || 'Kings Night'}</div>
          <h1 className="wr-moment__title">Wrapped açıldı</h1>
          <p className="wr-moment__text">Gecenin özeti hazır. Kim ne yaptı, hepsi burada.</p>
        </div>
        <div className="wr-moment__actions">
          <Button
            block
            size="lg"
            onClick={() => {
              setShow(false)
              navigate('wrapped')
            }}
          >
            Aç bak
          </Button>
          <button type="button" className="wr-glassbtn" onClick={() => setShow(false)}>
            Sonra
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- home tile

export function tile(party) {
  if (party?.party?.wrapped_open) return { subtitle: 'Hazır · aç bak', highlight: true }
  return { subtitle: 'Gece sonunda açılır' }
}
