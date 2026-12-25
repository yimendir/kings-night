// Small visual pieces of the card game: the playing card, crowns, the person picker sheet.
import { useState } from 'react'
import { Button, PlayerPicker, Sheet } from '../../ui/index.jsx'
import { CARDS } from './rules.js'
import { cx, suitGlyph, STAR } from './copy.js'

export function Crown({ on = true, size = 28 }) {
  return (
    <svg
      className={cx('gm-crown', on && 'gm-crown--on')}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M2.6 8.3l4.9 3.8L12 4.7l4.5 7.4 4.9-3.8-1.5 8.6H4.1L2.6 8.3z" />
      <rect x="4.1" y="18.4" width="15.8" height="2" rx="1" />
    </svg>
  )
}

/** The four crowns of the King's Cup. */
export function Crowns({ count = 0, size = 30 }) {
  return (
    <span className="gm-crowns" role="img" aria-label={`${count} / 4 King`}>
      {[1, 2, 3, 4].map((n) => (
        <Crown key={n} on={n <= count} size={size} />
      ))}
    </span>
  )
}

export function CardFace({ rank, suit }) {
  const joker = rank === 'JOKER'
  const red = suit === 'H' || suit === 'D'
  const glyph = suitGlyph(suit)
  const corner = (
    <>
      <b>{joker ? STAR : rank}</b>
      {!joker && <i>{glyph}</i>}
    </>
  )
  return (
    <div className={cx('gm-face', 'gm-face--front', red && 'gm-face--red', joker && 'gm-face--joker')}>
      <span className="gm-face__corner">{corner}</span>
      <span className="gm-face__mid">
        <span className={cx('gm-face__rank', rank === '10' && 'gm-face__rank--wide')}>{joker ? STAR : rank}</span>
        <span className="gm-face__suit">{joker ? 'JOKER' : glyph}</span>
      </span>
      <span className="gm-face__corner gm-face__corner--b">{corner}</span>
    </div>
  )
}

export function CardBack() {
  return (
    <div className="gm-face gm-face--back">
      <Crown size={44} />
    </div>
  )
}

/** The reveal: the card is dealt face down and turns over. Remount (key) to replay. */
export function FlipCard({ rank, suit }) {
  return (
    <div className="gm-flip">
      <div className="gm-flip__inner">
        <CardFace rank={rank} suit={suit} />
        <CardBack />
      </div>
    </div>
  )
}

/** Thumbnail of a card in its family colour. */
export function MiniCard({ rank, suit }) {
  const def = CARDS[rank]
  return (
    <span className={cx('gm-mini', `gm-tone-${def?.tone || 'pine'}`)} aria-hidden="true">
      <b>{rank === 'JOKER' ? STAR : rank}</b>
      {suit && <i>{suitGlyph(suit)}</i>}
    </span>
  )
}

function PickBody({ hint, players, exclude, confirm, onPick, busy, children }) {
  const [id, setId] = useState(null)
  const chosen = players.find((p) => p.id === id && !exclude.includes(p.id)) || null
  return (
    <div className="gm-pick">
      {hint && <p className="gm-pick__hint">{hint}</p>}
      <div className="gm-pick__list">
        <PlayerPicker players={players} exclude={exclude} value={chosen ? chosen.id : null} onChange={setId} />
      </div>
      <Button block size="lg" disabled={!chosen} loading={busy} onClick={() => chosen && onPick(chosen)}>
        {chosen ? confirm(chosen) : 'Birini seç'}
      </Button>
      {children}
    </div>
  )
}

/** Bottom sheet: choose one person, then confirm. `confirm(player)` returns the button label. */
export function PickSheet({ open, onClose, title, hint, players, exclude = [], confirm, onPick, busy, children }) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {open && (
        <PickBody hint={hint} players={players} exclude={exclude} confirm={confirm} onPick={onPick} busy={busy}>
          {children}
        </PickBody>
      )}
    </Sheet>
  )
}
