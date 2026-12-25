// The big-screen view for the TV in the room: a QR to join, what the app is, and what is happening
// right now. Read-only, needs no login, and teases instead of showing (photos stay blurred, gossip
// stays a number), so the only way to see more is to scan.
import { useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { serverNow, useParty, useSignal } from '../lib/store.js'
import { partyUrl } from '../lib/router.js'
import { mediaUrl, photoUrl } from '../lib/supabase.js'
import { Avatar } from '../ui/index.jsx'
import { buildFeed } from '../features/feed/index.jsx'
import { karaokeLink, karaokeOf, leaderboard, perfScore } from '../features/karaoke/logic.js'
import { CARDS, SUIT_GLYPH, nextTurn } from '../features/game/rules.js'
import ArenaStage from '../features/arena/Stage.jsx'
import { arenaOf } from '../features/arena/logic.js'
import './tv.css'

const SANTA = { name: 'Noel Baba', emoji: '🎅', team: 'chicks' }
const CARD_TITLES = {
  A: 'Waterfall',
  2: 'Two is you',
  3: 'Three is me',
  4: 'Four is floor',
  5: 'Five is guys',
  6: 'Six is chicks',
  7: 'Seven is heaven',
  8: 'Eight is mate',
  9: 'Nine is rhyme',
  10: 'Categories',
  J: 'Make a rule',
  Q: 'Question master',
  K: 'King',
  JOKER: 'Cheers',
}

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

// ---------------------------------------------------------------- voice

// Voice is off by default; when turned on it reads the turn and the drawn card with its rule.
const VOICE_MODES = ['off', 'all']
const VOICE_LABEL = { off: '🔇 Ses kapalı', all: '🔊 Ses açık' }

function say(text) {
  try {
    const synth = window.speechSynthesis
    if (!synth) return
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'tr-TR'
    const voice = synth.getVoices().find((v) => (v.lang || '').toLowerCase().startsWith('tr'))
    if (voice) u.voice = voice
    synth.cancel()
    synth.speak(u)
  } catch {
    /* no speech on this browser */
  }
}

/** Says whose turn it is (and, in "all" mode, the drawn card) out loud on the TV's computer. */
function useAnnouncer(mode, game, playersById, armed) {
  const spoken = useRef({ turn: null, card: null })
  // The first touch unlocks speech in the browser: say the current state again from there.
  useEffect(() => {
    spoken.current = { turn: null, card: null }
  }, [armed, mode])
  const turnKey = game?.status === 'playing' ? `${game.turnPlayerId}:${game.turnAt}` : null
  const cardId = game?.status === 'playing' ? game.card?.id || null : null
  useEffect(() => {
    if (mode === 'off' || !game || game.status !== 'playing') return
    const name = (id) => playersById[id]?.name || 'Sıradaki'
    if (cardId && cardId !== spoken.current.card) {
      spoken.current.card = cardId
      const def = CARDS[game.card.rank]
      say(`${name(game.card.by)} çekti. ${def?.title || ''}. ${def?.desc || ''}`)
      return
    }
    if (!cardId && turnKey && turnKey !== spoken.current.turn) {
      spoken.current.turn = turnKey
      say(`${name(game.turnPlayerId)}, sıra sende.`)
    }
  }, [mode, armed, turnKey, cardId, game, playersById])
}

function KingsBoard({ party, game, rows, now, qr }) {
  const { playersById, players } = party
  const turn = playersById[game.turnPlayerId]
  const card = game.card
  const def = card ? CARDS[card.rank] : null
  const red = card && (card.suit === 'H' || card.suit === 'D')
  let nextId = null
  try {
    nextId = nextTurn(game.turnPlayerId, players)
  } catch {
    nextId = null
  }
  const next = nextId && nextId !== game.turnPlayerId ? playersById[nextId] : null
  const kings = Math.min(4, Number(game.kings) || 0)
  const rules = Array.isArray(game.rules) ? game.rules : []
  const qm = game.qm ? playersById[typeof game.qm === 'string' ? game.qm : game.qm.id || game.qm.playerId] : null

  return (
    <div className="tv-kings">
      <div className="tv-turn" key={`t${game.turnAt}`}>
        <Avatar player={turn} size={120} className="tv-turn__avatar" />
        <div className="tv-turn__text">
          <div className="tv-turn__label">Sıra</div>
          <div className="tv-turn__name">{turn?.name || 'Masa hazır'}</div>
        </div>
        {next && (
          <div className="tv-turn__next">
            <div className="tv-turn__label">Sonra</div>
            <div className="tv-turn__nextname">{next.name}</div>
          </div>
        )}
      </div>

      <div className={`tv-kings__stage tv-kings__stage--${def?.tone || 'night'}`} key={card ? card.id : 'wait'}>
        {card ? (
          <>
            <div className={`tv-playcard${red ? ' tv-playcard--red' : ''}`}>
              <span className="tv-playcard__rank">{card.rank === 'JOKER' ? '★' : card.rank}</span>
              <span className="tv-playcard__suit">{card.rank === 'JOKER' ? 'JOKER' : SUIT_GLYPH[card.suit] || ''}</span>
            </div>
            <div className="tv-kings__text">
              <div className="tv-kings__label">{playersById[card.by]?.name || 'Biri'} çekti</div>
              <div className="tv-kings__big" lang="en">
                {def?.title || card.rank}
              </div>
              <div className="tv-kings__desc">{def?.desc}</div>
            </div>
          </>
        ) : (
          <div className="tv-kings__text">
            <div className="tv-kings__label">Kart bekleniyor</div>
            <div className="tv-kings__desc">{turn?.name || 'Sıradaki'} kartını çekecek. Herkes onu bekliyor.</div>
          </div>
        )}
      </div>

      <div className="tv-kings__meta">
        <div className="tv-kings__chip">
          <span className="tv-kings__chiplabel">King’s Cup</span>
          <span className="tv-kings__crowns">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={i < kings ? 'on' : ''}>
                👑
              </span>
            ))}
          </span>
        </div>
        {qm && (
          <div className="tv-kings__chip">
            <span className="tv-kings__chiplabel">Question master</span>
            <span className="tv-kings__chipvalue">{qm.name}</span>
          </div>
        )}
        <div className="tv-kings__chip">
          <span className="tv-kings__chiplabel">Kart</span>
          <span className="tv-kings__chipvalue">{game.drawCount || 0}</span>
        </div>
        {qr && (
          <div className="tv-kings__join">
            <span>
              Katılmak için
              <br />
              okut
            </span>
            <img src={qr} alt="Partiye giriş QR kodu" />
          </div>
        )}
      </div>

      {rules.length > 0 && (
        <div className="tv-kings__rules">
          <span className="tv-kings__chiplabel">Aktif kurallar</span>
          {rules.slice(-4).map((r, i) => (
            <span className="tv-kings__rule" key={r.id || i}>
              {typeof r === 'string' ? r : r.text}
            </span>
          ))}
        </div>
      )}

      <div className="tv__feed">
        {rows.slice(0, 2).map((r) => (
          <div className="tv-line" key={r.key}>
            <span className="tv-line__icon">{r.icon}</span>
            {r.who && <Avatar player={r.who} size={40} />}
            <span className="tv-line__text">
              {r.text}
              {r.hint && <span className="tv-line__hint"> · {r.hint}</span>}
            </span>
            <span className="tv-line__time">{ago(r.at, now)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Full-screen recap video. Starts with sound if the browser allows it, otherwise muted with a prompt. */
function TvVideo({ src }) {
  const ref = useRef(null)
  const [muted, setMuted] = useState(false)
  useEffect(() => {
    const v = ref.current
    if (!v) return undefined
    v.muted = false
    v.currentTime = 0
    v.play().catch(() => {
      v.muted = true
      setMuted(true)
      v.play().catch(() => {})
    })
    const unmute = () => {
      v.muted = false
      setMuted(false)
      v.play().catch(() => {})
    }
    window.addEventListener('pointerdown', unmute)
    window.addEventListener('keydown', unmute)
    return () => {
      window.removeEventListener('pointerdown', unmute)
      window.removeEventListener('keydown', unmute)
    }
  }, [src])
  return (
    <div className="tv-video-stage">
      <video ref={ref} src={src} playsInline preload="auto" />
      {muted && <div className="tv-video-stage__hint">Ses için ekrana bir kez tıkla</div>}
    </div>
  )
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

  // Karaoke is switched off for tonight: the TV never shows a stage.
  const k = { queue: [], history: [], current: null }
  const stage = null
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

  // Slideshow: walk through the latest photos, and jump to a new one the moment it lands.
  const SHOW_MAX = 30
  const [slide, setSlide] = useState(0)
  const newestId = photos[0]?.id
  useEffect(() => {
    setSlide(0)
  }, [newestId])
  useEffect(() => {
    const n = Math.min(photos.length, SHOW_MAX)
    if (n < 2) return undefined
    const t = window.setInterval(() => setSlide((i) => (i + 1) % n), 6000)
    return () => window.clearInterval(t)
  }, [photos.length])
  const shown = photos[Math.min(slide, Math.max(0, Math.min(photos.length, SHOW_MAX) - 1))]
  const upcoming = photos[(slide + 1) % Math.max(1, Math.min(photos.length, SHOW_MAX))]
  const shownKey = shown ? `photo:${shown.id}` : null
  const shownLikes = shownKey ? Object.values(feed.reactions.get(shownKey) || {}).reduce((n, l) => n + l.length, 0) : 0
  const shownComments = shownKey ? (feed.comments.get(shownKey) || []).length : 0

  // Full screen needs a click from someone at the computer: offer it until it is on.
  const [full, setFull] = useState(() => !!document.fullscreenElement)
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement)
    const onKey = (e) => {
      if (e.key === 'f' || e.key === 'F') toggleFull()
    }
    document.addEventListener('fullscreenchange', sync)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  function toggleFull() {
    try {
      if (document.fullscreenElement) document.exitFullscreen?.()
      else {
        const el = document.documentElement
        ;(el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)
      }
    } catch {
      /* not allowed here */
    }
  }

  // The arena takes the whole screen while a fight is on, and for a while after for the winner.
  const arena = arenaOf(party)
  const arenaOn = arena.status === 'playing' || (arena.status === 'done' && serverNow() - arena.endedAt < 25000)
  // The hosts can pin the TV to one thing ("arena"), so it does not wander between fights.
  const tvMode = party.party?.settings?.tv_mode || 'auto'
  const arenaLobby = !arenaOn && tvMode === 'arena'
  const gossipOn = !arenaOn && tvMode === 'overheard'
  const videoPath = party.party?.settings?.video_h
  const videoOn = !arenaOn && tvMode === 'video' && !!videoPath
  const lastRank =
    arena.status === 'done' && arena.winner
      ? [arena.winner, ...[...arena.order].reverse().filter((id) => id !== arena.winner)]
      : []

  // Break screen. With an end time it shows a live countdown and clears itself when it hits zero.
  const breakUntil = party.party?.settings?.tv_break_until
  const breakLeft = breakUntil ? new Date(breakUntil).getTime() - now : 0
  const breakOn = !!party.party?.settings?.tv_break && (!breakUntil || breakLeft > 0)

  const game = docs.game?.data
  const kingsMode = game?.status === 'playing' && !stage && tvMode === 'auto'
  const [voice, setVoice] = useState(() => {
    try {
      // Off unless someone turns it on at the TV (the room did not like the voice).
      return window.localStorage.getItem('kn:tv-voice2') === 'all' ? 'all' : 'off'
    } catch {
      return 'off'
    }
  })
  // Browsers only speak after someone has touched the page once.
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const arm = () => setArmed(true)
    window.addEventListener('pointerdown', arm, { once: true })
    window.addEventListener('keydown', arm, { once: true })
    return () => {
      window.removeEventListener('pointerdown', arm)
      window.removeEventListener('keydown', arm)
    }
  }, [])
  useAnnouncer(voice, game, playersById, armed)
  function cycleVoice() {
    const next = VOICE_MODES[(VOICE_MODES.indexOf(voice) + 1) % VOICE_MODES.length]
    setVoice(next)
    try {
      window.localStorage.setItem('kn:tv-voice2', next)
    } catch {
      /* private mode */
    }
    if (next === 'off') window.speechSynthesis?.cancel()
  }
  const kingsAt = party.party?.settings?.kings_at
  const wait = kingsAt ? new Date(kingsAt).getTime() - now : 0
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
    const open = game.card
    const title = open?.rank ? CARD_TITLES[open.rank] || open.rank : null
    const crowns = `👑 ${Math.min(4, Number(game.kings) || 0)}/4`
    kings = open
      ? {
          label: `Kings · açık kart · ${crowns}`,
          big: title,
          sub: `${playersById[open.by]?.name || playersById[game.turnPlayerId]?.name || 'Biri'} çekti`,
        }
      : {
          label: `Kings · sıra kimde · ${crowns}`,
          big: playersById[game.turnPlayerId]?.name || 'Masa hazır',
          sub: 'Kart çekmesi bekleniyor',
        }
  } else {
    kings = { label: 'Kings', big: 'Masa açık', sub: 'İlk kartı çekmek için QR’ı okut' }
  }

  return (
    <div className={`tv${kingsMode ? ' tv--kings' : ''}`} onDoubleClick={toggleFull}>
      {!full && !videoOn && (
        <button type="button" className="tv-full" onClick={toggleFull}>
          ⛶ Tam ekran yap
        </button>
      )}
      <div className="tv__glow" aria-hidden="true" />

      {arenaOn && <ArenaStage party={party} arena={arena} />}

      {arenaLobby && (
        <div className="tv-lobby">
          <div className="tv-lobby__head">
            <div className="tv-lobby__title">⚔️ Arena</div>
            <div className="tv-lobby__sub">
              Telefonundan Arena’ya gir. Ev sahibi başlatınca dövüş başlar. İt, çemberden düşür, son kalan sen ol.
            </div>
          </div>
          <div className="tv-lobby__body">
            <div className="tv-lobby__col">
              <div className="tv-lobby__label">Hazır olanlar · {arena.lobby.length}</div>
              <div className="tv-lobby__grid">
                {arena.lobby.map((id) => (
                  <div className="tv-lobby__p" key={id}>
                    <Avatar player={playersById[id]} size={80} />
                    <span>{playersById[id]?.name || 'Biri'}</span>
                  </div>
                ))}
                {arena.lobby.length === 0 && <div className="tv-lobby__empty">Henüz kimse girmedi. İlk sen gir.</div>}
              </div>
            </div>
            {lastRank.length > 0 && (
              <div className="tv-lobby__col tv-lobby__col--rank">
                <div className="tv-lobby__label">Son dövüş</div>
                {lastRank.slice(0, 6).map((id, i) => (
                  <div className={`tv-lobby__rank${i === 0 ? ' tv-lobby__rank--win' : ''}`} key={id}>
                    <span className="tv-lobby__pos">{i === 0 ? '🏆' : i + 1}</span>
                    <Avatar player={playersById[id]} size={44} />
                    <span>{playersById[id]?.name || 'Biri'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          {qr && (
            <div className="tv-lobby__qr">
              <span>
                Katılmak için
                <br />
                okut
              </span>
              <img src={qr} alt="Partiye giriş QR kodu" />
            </div>
          )}
        </div>
      )}

      {videoOn && <TvVideo key={party.party.settings.tv_video_at || 0} src={mediaUrl(videoPath)} />}

      {gossipOn && (
        <div className="tv-gossip">
          <div className="tv-gossip__text">
            <div className="tv-gossip__label">Overheard</div>
            <div className="tv-gossip__title">Ne duydun?</div>
            <div className="tv-gossip__sub">
              Bu gece kulağına çalınan en iyi cümleyi telefonundan yaz. Kimin yazdığı görünmez. Gece sonunda hepsi
              birden açılacak.
            </div>
            <div className="tv-gossip__count" key={quotes.length}>
              <span className="tv-gossip__n">{quotes.length}</span>
              <span>dedikodu yakalandı</span>
            </div>
            <div className="tv-gossip__how">Ana ekran → 👂 Overheard → yaz → Yakaladım</div>
          </div>
          {qr && (
            <div className="tv-gossip__qr">
              <img src={qr} alt="Partiye giriş QR kodu" />
              <span>Daha girmediysen okut</span>
            </div>
          )}
        </div>
      )}

      {breakOn && !arenaOn && (
        <div className="tv-break">
          {breakLeft > 0 ? (
            <>
              <div className="tv-break__sub">Kings başlıyor</div>
              <div className="tv-break__title tv-break__title--clock">{clock(breakLeft)}</div>
              <div className="tv-break__note">Bardağını doldur, yerine geç</div>
            </>
          ) : (
            <>
              <div className="tv-break__icons" aria-hidden="true">
                🚽 🚬
              </div>
              <div className="tv-break__title">Moladayız</div>
              <div className="tv-break__sub">{party.party.settings.tv_break}</div>
              <div className="tv-break__note">Kings birazdan kaldığı yerden devam ediyor</div>
            </>
          )}
        </div>
      )}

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

        <button type="button" className={`tv-voice${voice !== 'off' && !armed ? ' tv-voice--warn' : ''}`} onClick={cycleVoice}>
          {voice !== 'off' && !armed ? '🔈 Ses için ekrana bir kez tıkla' : VOICE_LABEL[voice]}
        </button>

        {kingsMode && <KingsBoard party={party} game={game} rows={rows} now={now} qr={qr} />}

        {!kingsMode && (
        <div className="tv__stats">
          <Stat value={players.length} label="kişi" />
          <Stat value={photos.length} label="fotoğraf" />
          <Stat value={quotes.length} label="dedikodu" />
          <Stat value={cards} label="kart" />
        </div>
        )}

        {!kingsMode && (
        <div className="tv__body">
          <div className="tv-show">
            {shown ? (
              <>
                <img className="tv-show__bg" src={photoUrl(shown.path)} alt="" />
                <img key={shown.id} className="tv-show__img" src={photoUrl(shown.path)} alt="" />
                {upcoming && upcoming.id !== shown.id && (
                  <img className="tv-show__preload" src={photoUrl(upcoming.path)} alt="" />
                )}
                <div className="tv-show__top">
                  <span className="tv-show__count">
                    {Math.min(slide, photos.length - 1) + 1} / {photos.length}
                  </span>
                </div>
                <div className="tv-show__cap">
                  <div className="tv-show__who">
                    <Avatar player={playersById[shown.player_id]} size={40} />
                    <span>
                      {playersById[shown.player_id]?.name || 'Biri'} · {ago(shown.created_at, now)}
                    </span>
                    <span className="tv-show__social">
                      ❤️ {shownLikes} · 💬 {shownComments}
                    </span>
                  </div>
                  {shown.caption && <div className="tv-show__text">{shown.caption}</div>}
                  <div className="tv-show__cta">Sen de çek, burada çıksın. Beğenmek ve yorum yazmak için QR’ı okut</div>
                </div>
              </>
            ) : (
              <div className="tv-show__empty">
                <div className="tv-show__emptyicon">📸</div>
                <div>Henüz fotoğraf yok</div>
                <div className="tv-show__cta">İlk kareyi sen çek, burada çıksın</div>
              </div>
            )}
          </div>

          <div className="tv__side">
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
          </div>
        </div>
        )}
      </section>
    </div>
  )
}
