import { useState } from 'react'
import { api, useParty } from '../lib/store.js'
import { navigate } from '../lib/router.js'
import { Avatar, Button, Sheet, toast } from '../ui/index.jsx'
import { features } from '../features/index.js'
import { ProfileFields } from './Join.jsx'

// Order is the hierarchy: the game, then the one thing everyone should do (add a photo), then the
// live stream of it, then the two personal ones, and the locked recap last and smallest.
const TILES = [
  { route: 'game', icon: '🃏', title: 'Kings', tone: 'pine', kind: 'hero', fallback: 'Kart çek, kurala uy' },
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
  { route: 'feed', icon: '⚡', title: 'Canlı akış', tone: 'night', kind: 'live', fallback: 'Fotoğraflar ve yazılanlar, anında' },
  { route: 'missions', icon: '🎯', title: 'Görevim', tone: 'berry', fallback: 'Sadece senin bildiğin', cta: 'Görevini aç' },
  { route: 'quotes', icon: '👂', title: 'Overheard', tone: 'gold', sub: 'Dedikoduları buraya yaz', cta: 'Yaz' },
  { route: 'wrapped', icon: '🔒', openIcon: '🎁', title: 'Wrapped', tone: 'night', kind: 'row', fallback: 'Gece sonunda açılır' },
]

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
    tile.kind === 'row' && !wrappedOpen && 'sc-tile--locked',
    info.highlight && 'sc-tile--pulse',
  ]
    .filter(Boolean)
    .join(' ')
  const badge =
    tile.kind !== 'spot' && info.badge != null && info.badge !== '' && info.badge !== 0 ? info.badge : null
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
          {(typeof tile.sub === 'function' ? tile.sub(party) : tile.sub) || info.subtitle || tile.fallback}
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
  const here = players.filter((p) => online.includes(p.id)).length

  return (
    <div className="sc-home kn-fadein">
      <header className="sc-home__head">
        <button className="sc-home__me" onClick={() => setProfile(true)} aria-label="Profilini düzenle">
          <Avatar player={me} size={46} />
          <span className="stack" style={{ '--gap': '1px' }}>
            <span className="t-tiny t-muted">{party.party.name}</span>
            <span className="sc-home__name">Selam, {me.name}</span>
          </span>
        </button>
        <button className="sc-home__people" onClick={() => navigate('people')}>
          <span className="sc-home__dot" />
          {here > 0 ? `${here} kişi burada` : `${players.length} kişi`}
        </button>
      </header>

      <div className="sc-tiles">
        {TILES.map((t) => (
          <Tile key={t.route} tile={t} party={party} />
        ))}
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
