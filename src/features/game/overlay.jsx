// Mounted on every screen. Three jobs for the guest:
//   1. "you drink" alerts, 2. a "your turn" pill when they are elsewhere, 3. the Seven-is-heaven button.
// And one job for the game: every open phone is a safety net (finish a race, move a stuck turn,
// re-send events another phone failed to log). All of those are idempotent.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { serverNow, useParty } from '../../lib/store.js'
import { navigate, useRoute } from '../../lib/router.js'
import { haptic, toast } from '../../ui/index.jsx'
import {
  RACE_END_MS,
  RACE_GRACE_MS,
  RACE_LEAD_MS,
  collectTaps,
  isSeated,
  stableJitter,
} from './rules.js'
import {
  finalizeRace,
  fixTurn,
  gameOf,
  pendingOutbox,
  seatChangedHere,
  sweepOutbox,
  tapRace,
} from './logic.js'
import { useNow } from './hooks.js'
import { Crown } from './bits.jsx'
import { clearAlerts, scanDrinks, useAlerts } from './alerts.js'
import { cx } from './copy.js'
import './game.css'

/**
 * While `active`: call `fn` after `delay` (+ up to `jitter` ms, so phones do not all fire at once),
 * then every `every` ms. `key` restarts it for a new subject.
 */
function useRetry(active, fn, { delay = 0, jitter = 0, every, key }) {
  const latest = useRef(fn)
  useEffect(() => {
    latest.current = fn
  })
  useEffect(() => {
    if (!active) return undefined
    let interval = null
    const fire = () => {
      Promise.resolve()
        .then(() => latest.current())
        .catch(() => {})
    }
    const timer = window.setTimeout(
      () => {
        fire()
        interval = window.setInterval(fire, every)
      },
      delay + Math.random() * jitter,
    )
    return () => {
      window.clearTimeout(timer)
      if (interval) window.clearInterval(interval)
    }
  }, [active, delay, jitter, every, key])
}

function useRaceTaps(events, raceId) {
  return useMemo(() => (raceId ? collectTaps(events, raceId) : []), [events, raceId])
}

function DrinkAlert({ items, onClose }) {
  const total = items.reduce((sum, a) => sum + a.sips, 0)
  const lines = items.slice(-3).reverse()
  return (
    <button type="button" className="gm-alert" onClick={onClose}>
      <span className="gm-alert__sips">
        <b className="t-num">{total}</b>
        <i>yudum</i>
      </span>
      <span className="gm-alert__body">
        {lines.map((line, i) => (
          <span key={line.id} className={cx('gm-alert__line', i === 0 && 'gm-alert__line--main')}>
            {line.text}
          </span>
        ))}
        {items.length > lines.length && (
          <span className="gm-alert__line">+{items.length - lines.length} tane daha</span>
        )}
      </span>
      <span className="gm-alert__ok">Tamam</span>
    </button>
  )
}

function RaceButton({ race, now, onTap }) {
  const left = race.at + RACE_LEAD_MS - now
  const live = left <= 0
  const count = Math.min(3, Math.max(1, Math.ceil(left / 1000)))
  const span = RACE_END_MS - RACE_LEAD_MS
  const remaining = Math.min(1, Math.max(0, (race.at + RACE_END_MS - now) / span))
  return (
    <div className="gm-race" role="dialog" aria-modal="true" aria-label="Seven is heaven">
      <div className="gm-race__top">
        <span className="gm-race__label" lang="en">
          Seven is heaven
        </span>
        <p className="gm-race__hint">{live ? 'En son basan içer' : 'Hazır ol'}</p>
      </div>
      <button
        type="button"
        className={cx('gm-race__btn', live && 'gm-race__btn--live')}
        disabled={!live}
        onPointerDown={live ? onTap : undefined}
        onClick={live ? onTap : undefined}
      >
        {live ? 'BAS' : count}
      </button>
      <div className="gm-race__bar" aria-hidden="true">
        <i style={{ transform: `scaleX(${live ? remaining : 1})` }} />
      </div>
    </div>
  )
}

export function Overlay() {
  const party = useParty()
  const { route } = useRoute()
  const { ready, me, events, playersById, gamePlayers } = party
  const g = gameOf(party)
  const meId = me?.id
  const playing = g?.status === 'playing'
  const card = playing ? g.card : null
  const race = card && card.rank === '7' && !card.result ? card : null
  const raceId = race?.id || null
  const now = useNow(!!race, 100)
  const [tappedId, setTappedId] = useState(null)
  const tapLock = useRef(null)
  const alerts = useAlerts()
  const onGame = route === 'game'
  useEffect(() => {
    // the overlay must never take itself down: a throw here would silence it until a reload
    try {
      scanDrinks(party, { onGame })
    } catch (err) {
      console.error(err)
    }
  }, [party, onGame])

  // ---- safety net 1: events a transition implied but nobody logged
  const onceKeys = useMemo(() => {
    const keys = new Set()
    for (const e of events) if (e.once_key) keys.add(e.once_key)
    return keys
  }, [events])
  const taps = useRaceTaps(events, raceId)
  const version = party.docs?.game?.version
  useEffect(() => {
    if (!meId) return undefined
    let pending = []
    try {
      pending = pendingOutbox(g, onceKeys)
    } catch (err) {
      console.error(err)
    }
    if (!pending.length) return undefined
    const wait = 4000 + stableJitter(meId, 4000)
    const due = Math.min(...pending.map((entry) => entry.at + wait)) - serverNow()
    const timer = window.setTimeout(() => sweepOutbox().catch(() => {}), Math.max(80, due))
    return () => window.clearTimeout(timer)
    // g is read fresh on every run; its version says when it changed
  }, [meId, version, onceKeys]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- safety net 2: the turn belongs to someone who left the table
  const holder = playing ? playersById[g.turnPlayerId] : null
  const turnStuck = !!meId && playing && !card && !isSeated(holder) && gamePlayers.length > 0
  useRetry(turnStuck, fixTurn, { delay: 500, jitter: 1500, every: 4000, key: g?.turnPlayerId })

  // ---- safety net 3: the race is over, write the result (one phone wins the write)
  const racers = race ? (race.seated || []).filter((id) => isSeated(playersById[id])) : []
  const everyoneIn = racers.length > 0 && racers.every((id) => taps.some((t) => t.p === id))
  const raceOver = !!race && !!meId && (everyoneIn || now >= race.at + RACE_END_MS + RACE_GRACE_MS)
  const drewIt = race?.by === meId // the drawer's phone goes first, the others are the backup
  useRetry(raceOver, () => finalizeRace(raceId), {
    delay: drewIt ? 0 : 150,
    jitter: drewIt ? 0 : 600,
    every: 2500,
    key: raceId,
  })

  // ---- my turn, somewhere else in the app
  const myTurn = playing && !card && !!me?.in_game && g.turnPlayerId === meId
  const myCard = !!card && card.by === meId && (card.rank !== '7' || !!card.result)
  const turnAt = g?.turnAt
  useEffect(() => {
    if (myTurn) haptic(24)
  }, [myTurn, turnAt])

  // the table took me off (I walked away on my turn): say so, once
  const seated = !!me?.in_game
  const wasSeated = useRef(seated)
  useEffect(() => {
    if (wasSeated.current && !seated && meId && !seatChangedHere()) {
      toast('Masada yoksun diye sıran geçildi. Dönünce Kings’te “Masadayım” de.', { ms: 5200 })
    }
    wasSeated.current = seated
  }, [seated, meId])

  if (!ready || !me) return null

  const iRace = !!race && !!me.in_game && racers.includes(meId)
  const iTapped = tappedId === raceId || taps.some((t) => t.p === meId)
  const showRace = iRace && !iTapped && now < race.at + RACE_END_MS
  const showPill = route !== 'game' && (myTurn || myCard)

  const tap = () => {
    if (!raceId || tapLock.current === raceId) return
    tapLock.current = raceId // pointerdown and click both land here: count the press once
    setTappedId(raceId)
    haptic(22)
    tapRace(raceId)
      .then(() => {
        if (route !== 'game') toast('Bastın', { tone: 'success', ms: 1600 })
      })
      .catch(() => {
        tapLock.current = null
        setTappedId(null)
        toast('Dokunuş gitmedi, tekrar bas', { tone: 'error' })
      })
  }

  if (!showRace && !showPill && !alerts.length) return null

  return createPortal(
    <>
      {showRace && <RaceButton race={race} now={now} onTap={tap} />}
      {(alerts.length > 0 || showPill) && (
        <div className="gm-ov">
          {alerts.length > 0 && <DrinkAlert items={alerts} onClose={clearAlerts} />}
          {showPill && (
            <button type="button" className="gm-turnpill" onClick={() => navigate('game')}>
              <Crown size={18} />
              <span>{myTurn ? 'Sıra sende' : 'Kartın seni bekliyor'}</span>
              <span aria-hidden="true">›</span>
            </button>
          )}
        </div>
      )}
    </>,
    document.body,
  )
}
