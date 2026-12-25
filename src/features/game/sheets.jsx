// "Bu gece" (sip scoreboard) and the card legend.
import { useMemo } from 'react'
import { Avatar, Chip, Empty, Sheet } from '../../ui/index.jsx'
import { CARDS, CARD_ORDER, scoreboard } from './rules.js'
import { MiniCard } from './bits.jsx'
import { cx } from './copy.js'

function ScoreBody({ party }) {
  const { events, playersById, me } = party
  const rows = useMemo(
    () => scoreboard(events).filter((r) => playersById[r.id] && !playersById[r.id].removed),
    [events, playersById],
  )
  const mine = rows.find((r) => r.id === me?.id)
  const myPlace = mine ? rows.indexOf(mine) + 1 : 0

  return (
    <div className="gm-score">
      <div className="gm-score__me">
        <div className="grow">
          <span className="gm-hero__label">Sen</span>
          <div className="gm-score__big t-num">
            {mine?.sips || 0} <span>yudum</span>
          </div>
        </div>
        {myPlace > 0 && <Chip tone="glass">{myPlace}. sıradasın</Chip>}
      </div>

      {rows.length ? (
        <div className="kn-list">
          {rows.map((r, i) => {
            const p = playersById[r.id]
            return (
              <div key={r.id} className={cx('kn-list__row', r.id === me?.id && 'gm-score__row--me')}>
                <span className="gm-score__place t-num">{i + 1}</span>
                <Avatar player={p} size={36} />
                <span className="grow gm-ellipsis gm-strong">{p.name}</span>
                <span className="gm-score__sips t-num">{r.sips}</span>
              </div>
            )
          })}
        </div>
      ) : (
        <Empty icon="🥂" title="Henüz kimse içmedi">
          İlk kart çekilince burası dolar.
        </Empty>
      )}
    </div>
  )
}

export function ScoreSheet({ open, onClose, party }) {
  return (
    <Sheet open={open} onClose={onClose} title="Bu gece">
      {open && <ScoreBody party={party} />}
    </Sheet>
  )
}

export function LegendSheet({ open, onClose }) {
  return (
    <Sheet open={open} onClose={onClose} title="Kartlar ne diyor?">
      <div className="gm-legend">
        {CARD_ORDER.map((rank) => (
          <div key={rank} className="gm-legend__row">
            <MiniCard rank={rank} />
            <div className="grow">
              <div className="gm-strong">{CARDS[rank].title}</div>
              <div className="t-small t-muted">{CARDS[rank].desc}</div>
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  )
}
