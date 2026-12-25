// The game screen between cards: the lobby before the first card, and the table while playing.
import { useMemo, useState } from 'react'
import { Avatar, Button, Card, Chip, Empty, Screen, Segment, haptic, toast } from '../../ui/index.jsx'
import { CARDS, TURN_SKIP_MS, isSeated, matesOf, nextTurn, seatOrder } from './rules.js'
import {
  benchPlayer,
  drawCard,
  fixTurn,
  removeRule,
  reportQmAnswer,
  reportRuleBreak,
  setSeated,
  skipTurn,
  startGame,
} from './logic.js'
import { useBusy } from './hooks.js'
import { Crown, Crowns, MiniCard, PickSheet } from './bits.jsx'
import { cx, lastSummary } from './copy.js'

function HeadActions({ onScore, onLegend }) {
  return (
    <div className="gm-head">
      <button type="button" className="gm-headbtn" onClick={onScore}>
        Bu gece
      </button>
      <button type="button" className="gm-headbtn gm-headbtn--round" aria-label="Kartlar ne diyor?" onClick={onLegend}>
        ?
      </button>
    </div>
  )
}

/** "Masadayım" / "Ara verdim" */
function SeatSwitch({ me }) {
  const [busy, run] = useBusy()
  const change = (value) => {
    const want = value === 'in'
    if (want === !!me.in_game) return
    run(async () => {
      await setSeated(want)
      // if it was my turn, hand it on right away instead of waiting for the others to notice
      if (!want) fixTurn().catch(() => {})
    })
  }
  return (
    <div className={cx('gm-seat', busy && 'gm-seat--busy')}>
      <Segment
        options={[
          { value: 'in', label: 'Masadayım' },
          { value: 'out', label: 'Ara verdim' },
        ]}
        value={me.in_game ? 'in' : 'out'}
        onChange={change}
      />
    </div>
  )
}

// ---------------------------------------------------------------- lobby

export function Lobby({ party, onScore, onLegend }) {
  const { me, gamePlayers, online } = party
  const [busy, run] = useBusy()
  const order = useMemo(() => seatOrder(gamePlayers), [gamePlayers])
  const seated = !!me.in_game
  // Only the hosts start the game: host mode, or a player the hosts listed as a starter.
  const starter = party.isHost || (party.party?.settings?.starters || []).includes(me.id)
  const canStart = starter && seated && order.length >= 2
  const hint = !starter
    ? 'Oyunu ev sahipleri başlatacak. Sen masada kal.'
    : !seated
      ? 'Başlatmak için önce masaya otur.'
      : order.length < 2
      ? 'Başlamak için masada en az 2 kişi lazım.'
      : 'Herkes hazırsa başlat. Sonradan gelen de oturur.'

  return (
    <Screen
      title="Kings"
      subtitle="Henüz başlamadı"
      right={<HeadActions onScore={onScore} onLegend={onLegend} />}
      footer={
        <div className="gm-foot">
          <p className="gm-foot__hint">{hint}</p>
          {starter && (
            <Button block size="lg" variant="gold" disabled={!canStart} loading={busy} onClick={() => run(startGame)}>
              Oyunu başlat
            </Button>
          )}
        </div>
      }
    >
      <Card tone="aurora" className="gm-hero kn-fadein">
        <span className="gm-hero__label" lang="en">
          Kings
        </span>
        <h1 className="t-display">Masa kuruluyor</h1>
        <p className="gm-hero__text">
          Sırayla kart çek, kart ne diyorsa o olur. Dördüncü King’i çeken ortadaki kupayı içer.
        </p>
      </Card>

      <SeatSwitch me={me} />

      <section className="gm-section">
        <div className="row-between">
          <span className="t-label">Masada</span>
          <span className="t-small t-muted t-num">{order.length} kişi</span>
        </div>
        {order.length ? (
          <div className="kn-list">
            {order.map((p) => (
              <div key={p.id} className="kn-list__row">
                <Avatar player={p} size={40} online={online.includes(p.id)} />
                <span className="grow gm-ellipsis gm-strong">{p.name}</span>
                {p.id === me.id && <Chip tone="pine">Sen</Chip>}
              </div>
            ))}
          </div>
        ) : (
          <Card tone="flat">
            <Empty icon="🪑" title="Masa boş">
              İlk oturan sen ol.
            </Empty>
          </Card>
        )}
      </section>
    </Screen>
  )
}

// ---------------------------------------------------------------- table

function kingsLine(kings) {
  if (kings >= 4) return 'Kupa içildi'
  if (kings === 3) return 'Son King kupayı içer'
  if (kings === 0) return 'Kupa boş'
  return `${kings} King çıktı, kupa doluyor`
}

export function Table({ party, g, now, onScore, onLegend }) {
  const { me, playersById, gamePlayers, isHost, online } = party
  const [busy, run] = useBusy()
  const [sheet, setSheet] = useState(null) // { kind: 'rule', ruleId } | { kind: 'qm' }

  const order = useMemo(() => seatOrder(gamePlayers), [gamePlayers])
  const holder = playersById[g.turnPlayerId]
  const holderHere = isSeated(holder)
  const mine = holderHere && holder.id === me.id
  const waited = now - (g.turnAt || now)
  const timedOut = waited > TURN_SKIP_MS
  const canSkip = !mine && order.length > 0 && (isHost || !holderHere || timedOut)
  const upNext = holderHere ? playersById[nextTurn(holder.id, Object.values(playersById))] : null

  // seat order, starting from whoever is playing now
  const queue = useMemo(() => {
    const at = order.findIndex((p) => p.id === g.turnPlayerId)
    return at <= 0 ? order : [...order.slice(at), ...order.slice(0, at)]
  }, [order, g.turnPlayerId])

  const rules = g.rules || []
  const qm = g.qm ? playersById[g.qm] : null
  const showQm = !!qm && !qm.removed
  const myMates = matesOf(me.id, g.mates)
    .map((id) => playersById[id])
    .filter((p) => p && !p.removed)
  const openRule = sheet?.kind === 'rule' ? rules.find((r) => r.id === sheet.ruleId) : null
  const remaining = g.deck?.length ?? 0

  const draw = () => {
    haptic(14)
    run(drawCard)
  }
  const skip = () => run(skipTurn)
  const sit = () => run(() => setSeated(true))
  const bench = () => run(() => benchPlayer(holder.id))

  const report = (fn, player) =>
    run(async () => {
      await fn()
      setSheet(null)
      toast(`${player.id === me.id ? 'Sen' : player.name} · 1 yudum`)
    })

  const footer = []
  if (mine) {
    footer.push(
      <Button key="draw" block size="lg" variant="gold" loading={busy} onClick={draw}>
        Kart çek
      </Button>,
    )
  } else {
    if (!me.in_game) {
      footer.push(
        <Button key="sit" block size="lg" variant="pine" loading={busy} onClick={sit}>
          Masaya otur
        </Button>,
      )
    }
    if (canSkip) {
      if (timedOut && holderHere) {
        footer.push(
          <p key="hint" className="gm-foot__hint">
            {holder.name} bir süredir çekmedi.
          </p>,
        )
      }
      footer.push(
        <Button key="skip" block variant="secondary" disabled={busy} onClick={skip}>
          Sırayı geç
        </Button>,
      )
      // someone who walked off without saying so would stall every round: let the table bench them
      if (holderHere && timedOut) {
        footer.push(
          <button key="bench" type="button" className="gm-textbtn" disabled={busy} onClick={bench}>
            {holder.name} ara verdi
          </button>,
        )
      }
    }
  }

  return (
    <Screen
      title="Kings"
      subtitle={`Deste ${g.deckNo || 1} · ${remaining} kart kaldı`}
      right={<HeadActions onScore={onScore} onLegend={onLegend} />}
      footer={footer.length ? <div className="gm-foot">{footer}</div> : null}
    >
      {mine ? (
        <Card tone="aurora" className="gm-turn gm-turn--mine kn-fadein">
          <div className="grow">
            <span className="gm-hero__label">Sıra sende</span>
            <h1 className="t-display">Kart çek</h1>
            <p className="gm-hero__text">Desteye dokun.</p>
          </div>
          <button type="button" className="gm-deck" onClick={draw} disabled={busy} aria-label="Kart çek">
            <span className="gm-deck__card" />
            <span className="gm-deck__card" />
            <span className="gm-deck__card gm-deck__card--top">
              <Crown size={40} />
            </span>
          </button>
        </Card>
      ) : holderHere ? (
        <Card tone="night" className="gm-turn kn-fadein" key={holder.id}>
          <Avatar player={holder} size={64} online={online.includes(holder.id)} />
          <div className="grow">
            <span className="t-label">Sıra</span>
            <div className="t-title gm-ellipsis">{holder.name}</div>
            <div className="t-small t-muted t-num">
              {waited > 8000 ? `${Math.floor(waited / 1000)} saniyedir bekliyoruz` : 'Kart çekiyor'}
              {upNext && upNext.id !== holder.id && ` · sonra ${upNext.id === me.id ? 'sen' : upNext.name}`}
            </div>
          </div>
        </Card>
      ) : (
        <Card tone="night" className="gm-turn">
          <div className="grow">
            <span className="t-label">Sıra</span>
            <div className="t-h2">{order.length ? 'Sıra geçiyor' : 'Masada kimse yok'}</div>
            <div className="t-small t-muted">
              {order.length ? 'Bir saniye.' : 'Oynamak için masaya otur.'}
            </div>
          </div>
        </Card>
      )}

      <Card tone="night" className={cx('gm-kings', g.kings === 3 && 'gm-kings--hot', g.kings >= 4 && 'gm-kings--done')}>
        <div className="grow">
          <span className="t-label" lang="en">
            King’s Cup
          </span>
          <div className="t-h2">{kingsLine(g.kings || 0)}</div>
        </div>
        <Crowns count={g.kings || 0} size={28} />
      </Card>

      {g.notice && g.notice.n === g.drawCount && (
        <div className="gm-note">
          <b>Yeni deste.</b> King sayacı ve mate’ler sıfırlandı, kurallar duruyor.
        </div>
      )}

      {g.last && CARDS[g.last.rank] && (
        <div className="gm-last">
          <MiniCard rank={g.last.rank} suit={g.last.suit} />
          <div className="grow">
            <span className="t-label">
              Son kart · <span lang="en">{CARDS[g.last.rank].title}</span>
            </span>
            <div className="gm-last__text">{lastSummary(g.last, playersById)}</div>
          </div>
        </div>
      )}

      {queue.length > 1 && (
        <section className="gm-section">
          <span className="t-label">Masa · {queue.length} kişi</span>
          <div className="gm-queue">
            {queue.map((p) => (
              <div key={p.id} className={cx('gm-queue__item', p.id === g.turnPlayerId && 'gm-queue__item--now')}>
                <Avatar player={p} size={44} online={online.includes(p.id)} />
                <span className="gm-queue__name">{p.id === me.id ? 'Sen' : p.name}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {showQm && (
        <section className="gm-section">
          <span className="t-label" lang="en">
            Question Master
          </span>
          <div className="gm-qm">
            <Avatar player={qm} size={44} />
            <div className="grow">
              <div className="gm-strong gm-ellipsis">{qm.id === me.id ? 'Sensin' : qm.name}</div>
              <div className="t-small t-muted">Sorusuna cevap veren içer.</div>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setSheet({ kind: 'qm' })}>
              Cevap verdi
            </Button>
          </div>
        </section>
      )}

      {rules.length > 0 && (
        <section className="gm-section">
          <span className="t-label">Kurallar · bozanı işaretle</span>
          <div className="kn-list">
            {rules
              .slice()
              .reverse()
              .map((r) => (
                <button key={r.id} type="button" className="kn-list__row gm-rulerow" onClick={() => setSheet({ kind: 'rule', ruleId: r.id })}>
                  <span className="grow">
                    <span className="gm-rulerow__text">{r.text}</span>
                    <span className="t-small t-muted">{playersById[r.by]?.name || 'Biri'} koydu</span>
                  </span>
                  <span className="gm-rulerow__go" aria-hidden="true">
                    ›
                  </span>
                </button>
              ))}
          </div>
        </section>
      )}

      {myMates.length > 0 && (
        <section className="gm-section">
          <span className="t-label">Mate’lerin · biri içerse sen de</span>
          <div className="row wrap">
            {myMates.map((p) => (
              <Chip key={p.id} tone="gold">
                {p.emoji} {p.name}
              </Chip>
            ))}
          </div>
        </section>
      )}

      <section className="gm-section">
        <span className="t-label">Sen</span>
        <SeatSwitch me={me} />
      </section>

      <PickSheet
        open={!!openRule}
        onClose={() => setSheet(null)}
        title="Kuralı kim bozdu?"
        hint={openRule ? `“${openRule.text}”` : null}
        players={order}
        busy={busy}
        confirm={(p) => (p.id === me.id ? 'Ben bozdum · 1 yudum' : `${p.name} içsin · 1 yudum`)}
        onPick={(p) => report(() => reportRuleBreak(openRule.id, p.id), p)}
      >
        {openRule && (isHost || openRule.by === me.id) && (
          <Button
            block
            variant="ghost"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await removeRule(openRule.id)
                setSheet(null)
              })
            }
          >
            Kuralı kaldır
          </Button>
        )}
      </PickSheet>

      <PickSheet
        open={sheet?.kind === 'qm' && showQm}
        onClose={() => setSheet(null)}
        title="Kim cevap verdi?"
        hint={showQm ? `Question Master: ${qm.name}` : null}
        players={order}
        exclude={g.qm ? [g.qm] : []}
        busy={busy}
        confirm={(p) => (p.id === me.id ? 'Ben cevap verdim · 1 yudum' : `${p.name} içsin · 1 yudum`)}
        onPick={(p) => report(() => reportQmAnswer(p.id), p)}
      />
    </Screen>
  )
}
