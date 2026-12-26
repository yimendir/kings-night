import { useEffect, useState } from 'react'
import { api, serverNow, useParty } from '../lib/store.js'
import { navigate } from '../lib/router.js'
import { Avatar, Button, Sheet, toast } from '../ui/index.jsx'
import { features } from '../features/index.js'
import { ProfileFields } from './Join.jsx'

// Order is the hierarchy: a slim Kings row (with its countdown until the game opens), the gallery,
// my secret mission, the live stream, then gossip and the locked recap.
const TILES = [
  { route: 'game', icon: '🃏', title: 'Kings', tone: 'pine', kind: 'top', fallback: 'Kart çek, kurala uy' },
  {
    route: 'photos',
    icon: '📸',
    label: 'Fotoğraflar',
    title: 'Parti galerisi',
    kind: 'spot',
    sub: (party) =>
      party.photos.length
        ? `Şu an ${party.photos.length} fotoğraf var. Gör, beğen, seninkini ekle.`
        : 'Henüz fotoğraf yok. İlkini sen ekle.',
    cta: '📸 Fotoğraf ekle',
  },
  {
    route: 'missions',
    icon: '🎯',
    label: 'Sadece senin bildiğin',
    title: 'Gizli görevin',
    tone: 'berry',
    kind: 'wide',
    fallback: 'Görevini aç, kimseye gösterme',
    cta: 'Görevini aç',
  },
  { route: 'arena', icon: '⚔️', title: 'Arena', tone: 'night', kind: 'row', fallback: 'Telefon kumanda, dövüş televizyonda' },
  { route: 'feed', icon: '⚡', title: 'Canlı akış', tone: 'night', kind: 'live', fallback: 'Fotoğraflar ve yazılanlar, anında' },
  { route: 'quotes', icon: '👂', title: 'Overheard', tone: 'gold', sub: 'Dedikoduları buraya yaz', cta: 'Yaz' },
  { route: 'wrapped', icon: '🔒', openIcon: '🎁', title: 'Wrapped', tone: 'night', kind: 'half', fallback: 'Gece sonunda açılır' },
]

// What is left on the home screen once the party is over.
const AFTER = ['photos', 'wrapped']

/** ms until the hosts open the card game (0 once it is time, or when no time is set). */
function kingsWait(party) {
  const at = party.party?.settings?.kings_at
  if (!at) return 0
  return Math.max(0, new Date(at).getTime() - serverNow())
}

function clock(ms) {
  const total = Math.ceil(ms / 1000)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function tileInfo(route, party) {
  try {
    return features[route]?.tile?.(party) || {}
  } catch (err) {
    console.error(err)
    return {}
  }
}

function Tile({ tile, party }) {
  const info = tileInfo(tile.route, party)
  const wrappedOpen = tile.route === 'wrapped' && party.party?.wrapped_open
  const tone = wrappedOpen ? 'aurora' : tile.tone
  const classes = [
    'sc-tile',
    'kn-card',
    tone && `kn-card--${tone}`,
    tile.kind && `sc-tile--${tile.kind}`,
    tile.route === 'wrapped' && !wrappedOpen && 'sc-tile--locked',
    info.highlight && 'sc-tile--pulse',
  ]
    .filter(Boolean)
    .join(' ')
  const wait = tile.route === 'game' ? kingsWait(party) : 0
  const soon = wait > 0
  let badge = tile.kind !== 'spot' && info.badge != null && info.badge !== '' && info.badge !== 0 ? info.badge : null
  if (soon) badge = `⏳ ${clock(wait)}`
  return (
    <button className={classes} onClick={() => navigate(tile.route)}>
      <span className="sc-tile__top">
        <span className="sc-tile__icon" aria-hidden="true">
          {wrappedOpen ? tile.openIcon : tile.icon}
        </span>
        {badge != null && <span className="kn-chip kn-chip--glass">{badge}</span>}
      </span>
      <span className="sc-tile__text">
        {tile.label && <span className="sc-tile__label">{tile.label}</span>}
        <span className="sc-tile__title">{tile.title}</span>
        <span className="sc-tile__sub">
          {soon
            ? `${Math.ceil(wait / 60000)} dk sonra başlıyor`
            : (typeof tile.sub === 'function' ? tile.sub(party) : tile.sub) || info.subtitle || tile.fallback}
        </span>
        {tile.cta && <span className="sc-tile__cta">{tile.cta}</span>}
      </span>
    </button>
  )
}

function ProfileSheet({ me, open, onClose }) {
  const [form, setForm] = useState({ name: me.name, team: me.team, emoji: me.emoji })
  const [busy, setBusy] = useState(false)
  async function save() {
    if (!form.name.trim()) return
    setBusy(true)
    try {
      await api.updateMe({ name: form.name.trim(), team: form.team, emoji: form.emoji })
      onClose()
    } catch {
      toast('Kaydedemedik, tekrar dene', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Profilin">
      <div className="stack" style={{ '--gap': '20px' }}>
        <ProfileFields value={form} onChange={setForm} />
        <Button block onClick={save} loading={busy} disabled={!form.name.trim()}>
          Kaydet
        </Button>
      </div>
    </Sheet>
  )
}

export default function Home() {
  const party = useParty()
  const { me, players, online, isHost } = party
  const [profile, setProfile] = useState(false)
  const hostInfo = isHost ? tileInfo('host', party) : null
  const counting = kingsWait(party) > 0
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!counting) return undefined
    const t = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(t)
  }, [counting])
  const here = players.filter((p) => online.includes(p.id)).length
  const ended = !!party.party?.settings?.ended
  const tiles = ended
    ? TILES.filter((t) => AFTER.includes(t.route)).map((t) => (t.route === 'wrapped' ? { ...t, kind: 'wide', label: 'Gecenin özeti' } : t))
    : TILES

  return (
    <div className="sc-home kn-fadein">
      <header className="sc-home__head">
        <button className="sc-home__me" onClick={() => setProfile(true)} aria-label="Profilini düzenle">
          <Avatar player={me} size={46} />
          <span className="stack" style={{ '--gap': '1px' }}>
            <span className="sc-home__party">{party.party.name}</span>
            <span className="sc-home__name">Selam, {me.name}</span>
          </span>
        </button>
        <button className="sc-home__people" onClick={() => navigate('people')}>
          <span className="sc-home__dot" />
          {here > 0 ? `${here} kişi burada` : `${players.length} kişi`}
        </button>
      </header>

      {ended && (
        <div className="sc-ended">
          <span className="sc-ended__title">Parti bitti, gece burada duruyor</span>
          <span className="sc-ended__sub">Fotoğrafları, videoyu ve Wrapped kartını telefonuna indirebilirsin.</span>
        </div>
      )}

      <div className="sc-tiles">
        {party.party?.settings?.video_v && (
          <button className="sc-tile sc-tile--video kn-card" onClick={() => navigate('video')}>
            <span className="sc-tile__text">
              <span className="sc-tile__label">Yeni</span>
              <span className="sc-tile__title">Gecenin videosu</span>
              <span className="sc-tile__sub">Bütün gece, bir buçuk dakikada</span>
            </span>
            <span className="sc-tile__play" aria-hidden="true">
              ▶
            </span>
          </button>
        )}
        {tiles.map((t) => (
          <Tile key={t.route} tile={t} party={party} />
        ))}
        {isHost && (
          <button className="sc-tile sc-tile--host kn-card kn-card--flat" onClick={() => navigate('remote')}>
            <span className="sc-tile__icon" aria-hidden="true">
              📺
            </span>
            <span className="sc-tile__text">
              <span className="sc-tile__title">TV kumandası</span>
              <span className="sc-tile__sub">Ekran modu, mola, geri sayım, Arena</span>
            </span>
          </button>
        )}
        {isHost && (
          <button className="sc-tile sc-tile--host kn-card kn-card--flat" onClick={() => navigate('host')}>
            <span className="sc-tile__icon" aria-hidden="true">
              🎛️
            </span>
            <span className="sc-tile__text">
              <span className="sc-tile__title">Ev sahibi paneli</span>
              <span className="sc-tile__sub">{hostInfo?.subtitle || 'QR, turlar, Wrapped'}</span>
            </span>
          </button>
        )}
      </div>

      {profile && <ProfileSheet me={me} open onClose={() => setProfile(false)} />}
    </div>
  )
}
