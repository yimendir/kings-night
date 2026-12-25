// The big-screen view for the TV in the room: a QR to join, what the app is, and what is happening
// right now. Read-only, needs no login, and teases instead of showing (photos stay blurred, gossip
// stays a number), so the only way to see more is to scan.
import { useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { serverNow, useParty, useSignal } from '../lib/store.js'
import { partyUrl } from '../lib/router.js'
import { photoUrl } from '../lib/supabase.js'
import { Avatar } from '../ui/index.jsx'
import { buildFeed } from '../features/feed/index.jsx'
import { karaokeLink, karaokeOf, leaderboard, perfScore } from '../features/karaoke/logic.js'
import './tv.css'

const SANTA = { name: 'Noel Baba', emoji: '🎅', team: 'chicks' }

function ago(iso, now) {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000)
  if (s < 45) return 'az önce'
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} dk önce`
  return `${Math.round(s / 3600)} sa önce`
}

function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/** The last things that happened, as short lines anyone walking past can read. */
function activity(party, feed) {
  const { playersById, events, quotes } = party
  const name = (id) => playersById[id]?.name || 'Biri'
  const rows = []
  for (const item of feed.items.slice(0, 40)) {
    if (item.type === 'photo') {
      rows.push({ key: item.key, at: item.at, who: playersById[item.player_id], icon: '📸', text: `${name(item.player_id)} fotoğraf ekledi`, hint: 'Görmek için QR’ı okut' })
    } else if (item.type === 'post') {
      rows.push({ key: item.key, at: item.at, who: playersById[item.player_id], icon: '💬', text: `${name(item.player_id)}: ${item.text}` })
    } else if (item.type === 'santa') {
      rows.push({ key: item.key, at: item.at, who: SANTA, icon: '🎅', text: item.text })
    } else if (item.type === 'dare') {
      rows.push({
        key: item.key,
        at: item.at,
        who: playersById[item.player_id],
        icon: item.emoji || '🎁',
        text: `${name(item.player_id)}, ${name(item.to)} için görev verdi`,
        hint: item.status === 'done' ? 'Yaptı ✅' : item.text,
      })
    }
  }
  for (const e of events.slice(-120)) {
    if (e.kind === 'kingscup') {
      rows.push({ key: `e${e.id}`, at: e.created_at, who: playersById[e.player_id], icon: '👑', text: `${name(e.player_id)} King’s Cup’ı içti` })
    } else if (e.kind === 'pair_found') {
      rows.push({ key: `e${e.id}`, at: e.created_at, who: playersById[e.player_id], icon: '🧩', text: `${name(e.player_id)} eşini buldu` })
    } else if (e.kind === 'mission_done') {
      rows.push({ key: `e${e.id}`, at: e.created_at, who: playersById[e.player_id], icon: '🎯', text: `${name(e.player_id)} gizli görevini tamamladı` })
    } else if (e.kind === 'draw' && e.data?.rank === 'K') {
      rows.push({ key: `e${e.id}`, at: e.created_at, who: playersById[e.player_id], icon: '🃏', text: `${name(e.player_id)} bir King çekti` })
    }
  }
  for (const q of quotes.slice(0, 6)) {
    rows.push({ key: `q${q.id}`, at: q.created_at, who: null, icon: '👂', text: 'Biri bir dedikodu yakaladı', hint: 'Gece sonunda açılacak' })
  }
  rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
  return rows.slice(0, 6)
}

function Stat({ value, label }) {
  const [bump, setBump] = useState(false)
  const prev = useRef(value)
  useEffect(() => {
    if (prev.current === value) return undefined
    prev.current = value
    setBump(true)
    const t = window.setTimeout(() => setBump(false), 700)
    return () => window.clearTimeout(t)
  }, [value])
  return (
    <div className={`tv-stat${bump ? ' tv-stat--bump' : ''}`}>
      <div className="tv-stat__n">{value}</div>
      <div className="tv-stat__l">{label}</div>
    </div>
  )
}

export default function Tv() {
  const party = useParty()
  const { players, photos, quotes, events, docs, playersById, online } = party
  const [qr, setQr] = useState(null)
  const [now, setNow] = useState(() => serverNow())
  const url = partyUrl()

  useEffect(() => {
    QRCode.toDataURL(url, { width: 900, margin: 2, errorCorrectionLevel: 'M' }).then(setQr, () => setQr(null))
  }, [url])

  useEffect(() => {
    const t = window.setInterval(() => setNow(serverNow()), 1000)
    return () => window.clearInterval(t)
  }, [])

  // Keep the TV awake where the browser allows it.
  useEffect(() => {
    let lock = null
    const ask = () => {
      navigator.wakeLock?.request('screen').then(
        (l) => {
          lock = l
        },
        () => {},
      )
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      document.removeEventListener('visibilitychange', ask)
      lock?.release?.().catch(() => {})
    }
  }, [])

  const feed = useMemo(() => buildFeed({ photos, events }), [photos, events])
  const rows = useMemo(() => activity(party, feed), [party, feed])
  const cards = useMemo(() => events.filter((e) => e.kind === 'draw').length, [events])

  const k = karaokeOf(party)
  const stage = k.current
  const [mic, setMic] = useState(0)
  const [claps, setClaps] = useState(0)
  useSignal('kmic', (p) => setMic(Number(p?.level) || 0))
  useSignal('kclap', () => setClaps((c) => Math.min(30, c + 1)))
  useEffect(() => {
    const t = window.setInterval(() => {
      setClaps((c) => Math.max(0, c - 1))
      setMic((m) => m * 0.8)
    }, 500)
    return () => window.clearInterval(t)
  }, [])
  const top = useMemo(() => leaderboard(k.history, events)[0], [k.history, events])
  const stageScore = stage ? perfScore(stage.id, events) : null

  const game = docs.game?.data
  const kingsAt = party.party?.settings?.kings_at
  const wait = kingsAt ? new Date(kingsAt).getTime() - now : 0
  const latest = photos[0]
  const group = feed.group

  let kings
  if (stage) {
    const singer = playersById[stage.playerId]?.name || 'Biri'
    kings =
      stage.phase === 'voting'
        ? { label: '🎤 Karaoke · puanlama', big: singer, sub: `${stageScore.voters} oy geldi. Puan vermek için QR’ı okut`, stage: true }
        : { label: '🎤 Karaoke · sahnede', big: singer, sub: stage.song, stage: true }
  } else if (wait > 0) {
    kings = { label: 'Kings başlıyor', big: clock(wait), sub: 'Kart oyununa oturmak için QR’ı okut' }
  } else if (game?.status === 'playing') {
    kings = { label: 'Kings oynanıyor', big: playersById[game.turnPlayerId]?.name || 'Masa hazır', sub: 'Sıra onda. Masaya oturmak için QR’ı okut' }
  } else {
    kings = { label: 'Kings', big: 'Masa açık', sub: 'İlk kartı çekmek için QR’ı okut' }
  }

  return (
    <div className="tv">
      <div className="tv__glow" aria-hidden="true" />

      <section className="tv__join">
        <div className="tv__kicker">Telefonunla okut</div>
        <div className="tv__qr">{qr ? <img src={qr} alt="Partiye giriş QR kodu" /> : <span className="kn-spinner" />}</div>
        <div className="tv__steps">
          <span>1 · Kamerayı aç</span>
          <span>2 · QR’ı okut</span>
          <span>3 · Adını yaz, gir</span>
        </div>
      </section>

      <section className="tv__main">
        <header className="tv__head">
          <div className="tv__headrow">
            <div className="tv__eyebrow">🎄 Canlı</div>
            <div className="tv__people">
              {players.slice(-8).map((p) => (
                <Avatar key={p.id} player={p} size={40} online={online.includes(p.id)} />
              ))}
            </div>
          </div>
          <h1 className="tv__title">{party.party?.name || 'Kings Night'}</h1>
          <p className="tv__lead">Fotoğraflar, gizli görevler, dedikodular ve Kings. Hepsi telefonunda.</p>
        </header>

        <div className="tv__stats">
          <Stat value={players.length} label="kişi burada" />
          <Stat value={photos.length} label="fotoğraf" />
          <Stat value={quotes.length} label="dedikodu" />
          <Stat value={cards} label="kart" />
        </div>

        <div className="tv__row">
          <div className={`tv-card ${kings.stage ? 'tv-card--stage' : 'tv-card--kings'}`}>
            <div className="tv-card__label">{kings.label}</div>
            <div className="tv-card__big">{kings.big}</div>
            <div className="tv-card__sub">{kings.sub}</div>
            {kings.stage && stage.phase === 'singing' && (
              <a className="tv-video" href={karaokeLink(stage.song)} target="_blank" rel="noopener noreferrer">
                ▶ Sözlü videoyu aç
              </a>
            )}
            {kings.stage && stage.phase === 'singing' && (
              <div className="tv-meters">
                <div className="tv-meter">
                  <span style={{ width: `${Math.round(mic * 100)}%` }} />
                </div>
                <div className="tv-meter tv-meter--clap">
                  <span style={{ width: `${Math.round((claps / 30) * 100)}%` }} />
                </div>
              </div>
            )}
            {!kings.stage && k.queue[0] && (
              <a className="tv-video" href={karaokeLink(k.queue[0].song)} target="_blank" rel="noopener noreferrer">
                ▶ Sıradaki karaoke: {playersById[k.queue[0].playerId]?.name || 'Biri'} · {k.queue[0].song}
              </a>
            )}
            {!kings.stage && top && (
              <div className="tv-card__sub">
                🎤 Karaoke lideri: {playersById[top.playerId]?.name || 'Biri'} · {top.total} puan
              </div>
            )}
          </div>

          <div className="tv-card tv-card--photo">
            {latest ? (
              <>
                <img key={latest.id} className="tv-card__blur" src={photoUrl(latest.path)} alt="" />
                <div className="tv-card__veil" />
                <div className="tv-card__label">Son fotoğraf</div>
                <div className="tv-card__big tv-card__big--sm">
                  {playersById[latest.player_id]?.name || 'Biri'} · {ago(latest.created_at, now)}
                </div>
                <div className="tv-card__sub">🔒 Galeride {photos.length} fotoğraf var. Görmek için QR’ı okut</div>
              </>
            ) : (
              <>
                <div className="tv-card__label">Parti galerisi</div>
                <div className="tv-card__big tv-card__big--sm">Henüz fotoğraf yok</div>
                <div className="tv-card__sub">İlk kareyi sen ekle</div>
              </>
            )}
          </div>
        </div>

        {group && (
          <div className="tv-group">
            <span className="tv-group__label">Ortak görev</span>
            <span className="tv-group__text">{group.text}</span>
            <span className="tv-group__n">
              {group.done.length} / {Math.max(players.length, group.done.length)}
            </span>
          </div>
        )}

        <div className="tv__feed">
          <div className="tv__feedhead">Şu an neler oluyor</div>
          {rows.length === 0 ? (
            <div className="tv-line tv-line--empty">Henüz sessiz. İlk hareketi sen yap.</div>
          ) : (
            rows.map((r) => (
              <div className="tv-line" key={r.key}>
                <span className="tv-line__icon">{r.icon}</span>
                {r.who && <Avatar player={r.who} size={40} />}
                <span className="tv-line__text">
                  {r.text}
                  {r.hint && <span className="tv-line__hint"> · {r.hint}</span>}
                </span>
                <span className="tv-line__time">{ago(r.at, now)}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  )
}
