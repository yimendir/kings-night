// Arena on the phone: sign up in the lobby, then the phone becomes a controller (stick + hit).
// The fight itself is on the TV page (Stage.jsx).
import { useEffect, useRef, useState } from 'react'
import { serverNow, useParty } from '../../lib/store.js'
import { navigate, useRoute } from '../../lib/router.js'
import { Avatar, Button, Chip, Screen, haptic, toast } from '../../ui/index.jsx'
import { joinArena } from './net.js'
import { arenaOf, joinLobby, leaveLobby, resetArena, startArena } from './logic.js'
import { CFG } from './sim.js'
import './arena.css'

function canRun(party) {
  return party.isHost || (party.party?.settings?.starters || []).includes(party.me?.id)
}

function Controller({ party, arena }) {
  const { me, code } = party
  const r = arena.roster.indexOf(me.id)
  const link = useRef(null)
  const dir = useRef(-1)
  const [knob, setKnob] = useState(null) // { ox, oy, x, y }
  const [st, setSt] = useState(null)
  const [stale, setStale] = useState(false)
  const lastSt = useRef(Date.now())
  const lastHp = useRef(CFG.HP)
  const admin = canRun(party)
  const [sure, setSure] = useState(false)
  // Two taps to end a fight, so a thumb slipping mid-fight cannot do it.
  function endFight() {
    if (!sure) {
      setSure(true)
      window.setTimeout(() => setSure(false), 2500)
      return
    }
    resetArena().catch(() => toast('Bitiremedik, tekrar dene', { tone: 'error' }))
  }

  useEffect(() => {
    const l = joinArena(code, {
      st: (p) => {
        if (p.g !== arena.gameId) return
        lastSt.current = Date.now()
        setSt(p)
      },
    })
    link.current = l
    // keep the current direction alive, and notice a silent TV
    const t = window.setInterval(() => {
      if (dir.current >= 0) l.send('in', { g: arena.gameId, r, a: dir.current })
      setStale(Date.now() - lastSt.current > 3500)
    }, 900)
    return () => {
      window.clearInterval(t)
      l.send('in', { g: arena.gameId, r, a: -1 })
      l.close()
    }
  }, [code, arena.gameId, r])

  const hp = st?.hp?.[r] ?? CFG.HP
  useEffect(() => {
    if (hp < lastHp.current) haptic([60, 60, 200])
    lastHp.current = hp
  }, [hp])

  function send(a) {
    if (a === dir.current) return
    dir.current = a
    link.current?.send('in', { g: arena.gameId, r, a })
  }

  function onDown(e) {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setKnob({ ox: e.clientX, oy: e.clientY, x: 0, y: 0 })
  }
  function onMove(e) {
    if (!knob) return
    const dx = e.clientX - knob.ox
    const dy = e.clientY - knob.oy
    const mag = Math.hypot(dx, dy)
    const k = mag > 56 ? 56 / mag : 1
    setKnob({ ...knob, x: dx * k, y: dy * k })
    if (mag < 14) send(-1)
    else send(((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % CFG.DIRS) + CFG.DIRS) % CFG.DIRS)
  }
  function onUp() {
    setKnob(null)
    send(-1)
  }

  function hit() {
    haptic(10)
    link.current?.send('hit', { g: arena.gameId, r })
  }

  const dead = hp <= 0
  return (
    <div className="ar-pad">
      <div className="ar-pad__top">
        <button type="button" className="ar-pad__exit" onClick={() => navigate('home')} aria-label="Çık">
          ✕
        </button>
        <span className="ar-pad__hp">{dead ? '💀 Elendin' : '🟢 Arenadasın'}</span>
        {admin ? (
          <button type="button" className={`ar-pad__end${sure ? ' ar-pad__end--sure' : ''}`} onClick={endFight}>
            {sure ? 'Emin misin?' : 'Dövüşü bitir'}
          </button>
        ) : (
          <span className="ar-pad__tv">Televizyona bak</span>
        )}
      </div>
      {stale && <div className="ar-pad__warn">Televizyon ekranından sinyal gelmiyor. Sayfa açık mı?</div>}
      {dead ? (
        <div className="ar-pad__dead">
          <div className="ar-pad__deadicon">💀</div>
          <div>Elendin. Gerisini televizyondan izle.</div>
        </div>
      ) : (
        <div className="ar-pad__body">
          <div
            className="ar-stick"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            <div className="ar-stick__base">
              <div
                className="ar-stick__knob"
                style={{ transform: `translate(${knob ? knob.x : 0}px, ${knob ? knob.y : 0}px)` }}
              />
            </div>
            <span className="ar-stick__label">Yön</span>
          </div>
          <button type="button" className="ar-hit" onPointerDown={hit}>
            VUR
          </button>
        </div>
      )}
    </div>
  )
}

export default function ArenaScreen() {
  const party = useParty()
  const { me, playersById } = party
  const arena = arenaOf(party)
  const [busy, setBusy] = useState(false)
  if (!me) return null

  const admin = canRun(party)
  const inLobby = arena.lobby.includes(me.id)
  const inGame = arena.status === 'playing' && arena.roster.includes(me.id)

  async function run(fn, failText) {
    if (busy) return
    setBusy(true)
    try {
      const res = await fn()
      if (res && res.ok === false && !res.aborted) toast(failText, { tone: 'error' })
    } catch {
      toast(failText, { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  if (inGame) return <Controller key={arena.gameId} party={party} arena={arena} />

  const ranking = arena.status === 'done' ? [arena.winner, ...[...arena.order].reverse().filter((id) => id !== arena.winner)] : []

  return (
    <Screen title="Arena" subtitle="Telefon kumanda, dövüş televizyonda">
      <section className="ar-hero">
        <div className="ar-hero__label">{arena.status === 'playing' ? 'Dövüş sürüyor' : arena.status === 'done' ? 'Bitti' : 'Canlı dövüş'}</div>
        {arena.status === 'done' && arena.winner ? (
          <div className="ar-hero__win">
            <Avatar player={playersById[arena.winner]} size={64} />
            <div>
              <div className="ar-hero__title">{playersById[arena.winner]?.name || 'Biri'}</div>
              <div className="ar-hero__text">Arenanın galibi</div>
            </div>
          </div>
        ) : (
          <>
            <div className="ar-hero__title">Son kalan kazanır</div>
            <div className="ar-hero__text">
              Yön koluyla koş, VUR ile rakibini it. Çemberden düşen elenir. Çember gittikçe daralır.
            </div>
          </>
        )}
        {arena.status === 'playing' && <Chip tone="gold">Bu tura girmedin · televizyondan izle</Chip>}
      </section>

      {arena.status !== 'playing' && (
        <Button
          block
          size="lg"
          variant={inLobby ? 'secondary' : 'berry'}
          loading={busy}
          onClick={() => run(inLobby ? leaveLobby : joinLobby, 'Olmadı, tekrar dene')}
        >
          {inLobby ? 'Arenadan çık' : '⚔️ Arenaya gir'}
        </Button>
      )}

      {admin && arena.status !== 'playing' && (
        <Button block variant="gold" disabled={arena.lobby.length < 2 || busy} onClick={() => run(startArena, 'Başlatamadık')}>
          Dövüşü başlat · {arena.lobby.length} kişi
        </Button>
      )}
      {admin && arena.status === 'playing' && (
        <Button block variant="secondary" disabled={busy} onClick={() => run(resetArena, 'Olmadı')}>
          Dövüşü iptal et
        </Button>
      )}
      {!admin && arena.status !== 'playing' && (
        <p className="t-small t-muted t-center">Dövüşü ev sahibi başlatır. Televizyon sayfası açık olmalı.</p>
      )}

      {ranking.length > 0 && (
        <>
          <div className="t-label">Sıralama</div>
          <div className="kn-list">
            {ranking.map((id, i) => (
              <div className="kn-list__row" key={id}>
                <span className="ar-pos">{i === 0 ? '🏆' : i + 1}</span>
                <Avatar player={playersById[id]} size={36} />
                <span className="grow" style={{ fontWeight: 700 }}>
                  {playersById[id]?.name || 'Biri'}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="t-label">Arenada · {arena.lobby.length}</div>
      {arena.lobby.length === 0 ? (
        <p className="t-small t-muted">Henüz kimse girmedi.</p>
      ) : (
        <div className="ar-lobby">
          {arena.lobby.map((id) => (
            <div className="ar-lobby__p" key={id}>
              <Avatar player={playersById[id]} size={44} />
              <span>{playersById[id]?.name || 'Biri'}</span>
            </div>
          ))}
        </div>
      )}
    </Screen>
  )
}

/** When a fight starts, take everyone who signed up straight to their controller. */
export function Overlay() {
  const party = useParty()
  const { route } = useRoute()
  const arena = arenaOf(party)
  const seen = useRef(null)
  const { me } = party
  const startedAt = party.docs?.arena?.data?.startedAt || 0

  useEffect(() => {
    if (!me) return
    if (seen.current === null) {
      seen.current = arena.gameId
      return
    }
    if (arena.gameId === seen.current) return
    seen.current = arena.gameId
    if (arena.status === 'playing' && arena.roster.includes(me.id) && serverNow() - startedAt < 20000 && route !== 'arena') {
      haptic([30, 60, 30])
      navigate('arena')
    }
  }, [arena.gameId, arena.status, arena.roster, me, route, startedAt])

  return null
}

export function tile(party) {
  const arena = arenaOf(party)
  const { me, playersById } = party
  if (arena.status === 'playing') {
    return { subtitle: arena.roster.includes(me?.id) ? 'Dövüş başladı · kumandana dön' : 'Dövüş sürüyor · televizyonda', badge: 'canlı', highlight: true }
  }
  if (arena.status === 'done' && arena.winner) {
    return { subtitle: `Son galip: ${playersById[arena.winner]?.name || 'Biri'}`, badge: arena.lobby.length || null }
  }
  return {
    subtitle: arena.lobby.length ? `${arena.lobby.length} kişi hazır` : 'Telefon kumanda, dövüş televizyonda',
    badge: arena.lobby.length || null,
  }
}
