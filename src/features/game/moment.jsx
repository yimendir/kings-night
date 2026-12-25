// The drawn card: a full-bleed moment on every phone. The drawer gets the controls.
import { useEffect, useMemo, useState } from 'react'
import { serverNow } from '../../lib/store.js'
import { navigate } from '../../lib/router.js'
import { Avatar, Button, celebrate, haptic } from '../../ui/index.jsx'
import {
  CARDS,
  CARD_CLOSE_MS,
  CATEGORIES,
  RACE_END_MS,
  RACE_LEAD_MS,
  RESULT_HOLD_MS,
  RHYME_WORDS,
  RULE_IDEAS,
  RULE_MAX,
  cleanRule,
  collectTaps,
  isSeated,
  seatOrder,
} from './rules.js'
import { closeCard, rerollCard, resolveCard } from './logic.js'
import { useBusy } from './hooks.js'
import { Crowns, FlipCard, PickSheet } from './bits.jsx'
import { cx, nameOf } from './copy.js'

// what the others read while the drawer is busy with the card
const WAITING = { pick: 'seçiyor', rule: 'kuralını yazıyor', auto: 'devam edecek' }

function RuleForm({ busy, onSubmit }) {
  const [text, setText] = useState('')
  const clean = cleanRule(text)
  return (
    <form
      className="gm-rule"
      onSubmit={(e) => {
        e.preventDefault()
        if (clean) onSubmit(clean)
      }}
    >
      <input
        className="gm-rule__input"
        value={text}
        maxLength={RULE_MAX}
        placeholder="Kuralını yaz"
        aria-label="Kural"
        autoComplete="off"
        enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
      />
      <div className="gm-rule__ideas">
        {RULE_IDEAS.map((idea) => (
          <button key={idea} type="button" className="gm-idea" onClick={() => setText(idea)}>
            {idea}
          </button>
        ))}
      </div>
      <Button block size="lg" type="submit" disabled={!clean} loading={busy}>
        Kuralı koy
      </Button>
    </form>
  )
}

function RaceBoard({ result, playersById, meId }) {
  const losers = new Set(result.losers)
  const row = (id, place, note) => {
    const p = playersById[id]
    return (
      <div key={id} className={cx('gm-board__row', losers.has(id) && 'gm-board__row--lost')}>
        <span className="gm-board__place t-num">{place}</span>
        <Avatar player={p} size={32} />
        <span className="grow gm-ellipsis gm-strong">{id === meId ? 'Sen' : p?.name || 'Biri'}</span>
        <span className="gm-board__note t-num">{note}</span>
        {losers.has(id) && <span className="gm-board__tag">içer</span>}
      </div>
    )
  }
  return (
    <div className="gm-board">
      {result.order.map((o, i) =>
        row(o.p, i + 1, i === 0 ? 'ilk' : o.gap == null ? '' : `+${(o.gap / 1000).toFixed(2)} sn`),
      )}
      {result.missed.map((id) => row(id, '·', 'basmadı'))}
      {!result.order.length && !result.missed.length && <p className="gm-moment__status">Masada kimse yoktu.</p>}
    </div>
  )
}

export function Moment({ party, g, now }) {
  const { me, playersById, gamePlayers, events, isHost } = party
  const card = g.card
  const def = CARDS[card.rank]
  const [busy, run] = useBusy()
  const [picking, setPicking] = useState(false)

  const drawer = playersById[card.by]
  const mine = card.by === me.id
  const drawerName = nameOf(playersById, card.by)
  const order = useMemo(() => seatOrder(gamePlayers), [gamePlayers])
  const fourth = card.rank === 'K' && card.kingNo >= 4
  const isRace = def.kind === 'race'
  const result = card.result || null

  // the reveal is a beat: start at the top, a buzz for everyone, confetti for the fourth king
  useEffect(() => {
    window.scrollTo(0, 0)
    if (serverNow() - card.at > 6000) return
    haptic(fourth ? [40, 60, 40, 60, 140] : 18)
    if (fourth) celebrate()
    // only when a new card appears
  }, [card.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const taps = useMemo(
    () => (isRace && !result ? collectTaps(events, card.id) : []),
    [events, card.id, isRace, result],
  )
  const racers = isRace ? (card.seated || []).filter((id) => isSeated(playersById[id])) : []
  const tappedCount = racers.filter((id) => taps.some((t) => t.p === id)).length
  const iTapped = taps.some((t) => t.p === me.id)
  const iRace = racers.includes(me.id)

  const stuck = now - card.at > CARD_CLOSE_MS
  const canForce =
    isHost || !isSeated(drawer) || stuck || (!!result && now - result.at > RESULT_HOLD_MS)

  const title = fourth ? 'King’s Cup' : def.title
  let desc = def.desc
  if (card.rank === 'K') {
    desc = fourth
      ? 'Dördüncü King. Ortadaki kupa kartı çekenin.'
      : `${card.kingNo}. King. Kartı çeken bardağından ortadaki kupaya döker.`
  }
  if (isRace && result) {
    desc = result.losers.length ? 'En yavaşlar belli oldu. 1 yudum.' : 'Herkes yetişti. Kimse içmiyor.'
  }

  const finish = (choice) => run(() => resolveCard(card.id, choice))
  const force = () => run(() => closeCard(card.id))
  const reroll = () => run(() => rerollCard(card.id))

  const hasPrompt = (card.rank === '10' || card.rank === '9') && card.pick != null
  const prompt = hasPrompt ? (card.rank === '10' ? CATEGORIES[card.pick] : RHYME_WORDS[card.pick]) : null

  let raceStatus = null
  if (isRace && !result) {
    const left = card.at + RACE_END_MS - now
    if (now < card.at + RACE_LEAD_MS) raceStatus = 'Hazır ol'
    else if (left > 0) raceStatus = `${tappedCount}/${racers.length} bastı`
    else raceStatus = 'Sonuç geliyor'
    if (iRace && iTapped && left > 0) raceStatus = `Bastın · ${tappedCount}/${racers.length}`
  }

  let actions
  if (isRace) {
    actions = (
      <>
        {raceStatus && <p className="gm-moment__status t-num">{raceStatus}</p>}
        {result && (mine || canForce) && (
          <Button block size="lg" loading={busy} onClick={() => (mine ? finish({}) : force())}>
            Devam
          </Button>
        )}
        {result && !mine && !canForce && <p className="gm-moment__status">{drawerName} devam edecek</p>}
        {!result && (isHost || stuck) && (
          <Button block variant="ghost" className="gm-glass" disabled={busy} onClick={force}>
            Kartı kapat
          </Button>
        )}
      </>
    )
  } else if (mine) {
    actions = (
      <>
        {def.kind === 'auto' && (
          <Button block size="lg" loading={busy} onClick={() => finish({})}>
            {fourth ? 'Kupayı içtim' : def.cta}
          </Button>
        )}
        {def.kind === 'pick' && (
          <Button block size="lg" disabled={busy} onClick={() => setPicking(true)}>
            {def.cta}
          </Button>
        )}
        {def.kind === 'rule' && <RuleForm busy={busy} onSubmit={(text) => finish({ text })} />}
        {card.rank === '10' && (
          <Button block variant="ghost" className="gm-glass" disabled={busy} onClick={reroll}>
            Başka kategori
          </Button>
        )}
        {card.rank === '9' && (
          <Button block variant="ghost" className="gm-glass" disabled={busy} onClick={reroll}>
            {hasPrompt ? 'Başka kelime öner' : 'Kelime öner'}
          </Button>
        )}
        {def.kind !== 'auto' && (
          <button type="button" className="gm-textbtn" disabled={busy} onClick={force}>
            Pas geç
          </button>
        )}
      </>
    )
  } else {
    actions = (
      <>
        <p className="gm-moment__status">
          {stuck ? `${drawerName} bir süredir cevap vermedi.` : `${drawerName} ${WAITING[def.kind] || 'devam edecek'}`}
        </p>
        {canForce && (
          <Button block variant="ghost" className="gm-glass" disabled={busy} onClick={force}>
            Kartı kapat
          </Button>
        )}
      </>
    )
  }

  return (
    <div className={cx('gm-moment', `gm-tone-${def.tone}`, result && 'gm-moment--compact')}>
      <div className="gm-moment__bar">
        <button type="button" className="gm-moment__back" aria-label="Ana ekran" onClick={() => navigate('home')}>
          ‹
        </button>
        <span className="gm-pill">
          <Avatar player={drawer} size={24} />
          <span className="gm-ellipsis">{mine ? 'Sen çektin' : `${drawerName} çekti`}</span>
        </span>
        <span className="grow" />
        <span className="gm-pill t-num">{g.deck?.length ?? 0} kart kaldı</span>
      </div>

      <div className="gm-moment__stage">
        <FlipCard rank={card.rank} suit={card.suit} />
      </div>

      <div className="gm-moment__text">
        {card.rank === 'K' && <Crowns count={card.kingNo} size={34} />}
        <h1 className="gm-moment__title">{title}</h1>
        <p className="gm-moment__desc">{desc}</p>
        {prompt && (
          <div className="gm-prompt" key={card.pick}>
            <span className="gm-prompt__label">{card.rank === '10' ? 'Kategori' : 'Kelime'}</span>
            <span className="gm-prompt__value">{prompt}</span>
          </div>
        )}
        {result && <RaceBoard result={result} playersById={playersById} meId={me.id} />}
      </div>

      <div className="gm-moment__actions">{actions}</div>

      {def.kind === 'pick' && (
        <PickSheet
          open={picking && mine}
          onClose={() => setPicking(false)}
          title={def.pickTitle}
          players={order}
          exclude={def.pickSelf ? [] : [me.id]}
          busy={busy}
          confirm={(p) => {
            if (card.rank === '8') return `${p.name} mate’im olsun`
            if (p.id === me.id) return `Ben içiyorum · ${def.sips} yudum`
            return `${p.name} içsin · ${def.sips} yudum`
          }}
          onPick={(p) => finish({ target: p.id })}
        />
      )}
    </div>
  )
}
