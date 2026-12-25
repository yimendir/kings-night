import { useState } from 'react'
import { Avatar, Button, Card, Chip, Sheet } from '../../ui/index.jsx'
import { foundEvent, soloDef } from './pure.js'

/** My points and the way into the leaderboard. */
export function PointsCard({ row, total, onOpen }) {
  const points = row?.points || 0
  return (
    <Card className="ms-points">
      <div className="grow">
        <span className="t-label">Puanın</span>
        <div className="ms-points__num t-num" key={points}>
          {points}
        </div>
        <p className="t-small t-muted">
          {points > 0 ? `${total} kişi içinde ${row.place}. sıradasın` : 'İlk görevini bitir, sıralamaya gir'}
        </p>
      </div>
      <Button variant="secondary" onClick={onOpen}>
        Sıralama
      </Button>
    </Card>
  )
}

export function BoardSheet({ open, rows, meId, onClose }) {
  const anyone = rows.some((r) => r.points > 0)
  return (
    <Sheet open={open} onClose={onClose} title="Sıralama">
      {!anyone && <p className="t-muted ms-board__empty">Henüz kimse puan almadı. İlk sen ol.</p>}
      <div className="kn-list ms-board">
        {rows.map((r) => (
          <div key={r.player.id} className={`kn-list__row${r.player.id === meId ? ' ms-board__me' : ''}`}>
            <span className="ms-board__place t-num">{r.points > 0 ? r.place : '–'}</span>
            <Avatar player={r.player} size={40} />
            <span className="grow ms-board__name">
              {r.player.name}
              {r.player.id === meId && <span className="t-faint"> · sen</span>}
            </span>
            <span className="ms-board__pts t-num">{r.points}</span>
          </div>
        ))}
      </div>
    </Sheet>
  )
}

const ICON = { learn: '🔎', do: '🤝', auto: '⚡', photo: '📸', quote: '💬', draw: '🃏', pair: '🧭' }
const SHORT = 4

function describe(m, { events, meId, playersById, round }) {
  if (m.kind === 'pair') {
    const r = Number(m.round) || 0
    const partnerId = foundEvent(events, meId, r)?.data?.partner ?? m.data?.partnerIds?.[0]
    const name = playersById[partnerId]?.name
    // the word stays hidden while a third guest may still be looking for it
    const word = m.data?.word && (r < round || (m.data.partnerIds || []).length < 2) ? ` · ${m.data.word}` : ''
    return { icon: ICON.pair, title: name ? `Eşini buldun: ${name}` : 'Eşini buldun', sub: `${r}. tur${word}` }
  }
  let sub = ''
  if (m.data?.answer) sub = `“${m.data.answer}”`
  else if (m.data?.with?.length) {
    sub = m.data.with.map((id) => playersById[id]?.name).filter(Boolean).join(', ')
  }
  const auto = m.data?.auto || soloDef(m)?.auto
  return { icon: ICON[auto] || ICON[m.data?.type] || '✅', title: m.title, sub }
}

/** What I have finished tonight, newest first. */
export function History({ list, events, meId, playersById, round }) {
  const [all, setAll] = useState(false)
  if (!list.length) {
    return <p className="t-small t-faint ms-history__empty">Bitirdiğin görevler burada birikir.</p>
  }
  const shown = all ? list : list.slice(0, SHORT)
  return (
    <section className="ms-history">
      <div className="row-between">
        <h2 className="t-label">Tamamladıkların</h2>
        <Chip>{list.length}</Chip>
      </div>
      <div className="kn-list">
        {shown.map((m) => {
          const d = describe(m, { events, meId, playersById, round })
          return (
            <div key={m.id} className="kn-list__row">
              <span className="ms-history__icon" aria-hidden="true">
                {d.icon}
              </span>
              <span className="grow">
                <span className="ms-history__title">{d.title}</span>
                {d.sub && <span className="ms-history__sub">{d.sub}</span>}
              </span>
              <span className="ms-history__pts t-num">+{Number(m.points) || 0}</span>
            </div>
          )
        })}
      </div>
      {list.length > SHORT && (
        <Button block variant="ghost" onClick={() => setAll((v) => !v)}>
          {all ? 'Daha az göster' : `Hepsini göster (${list.length})`}
        </Button>
      )}
    </section>
  )
}
