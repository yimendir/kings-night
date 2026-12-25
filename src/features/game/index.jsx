// Kings, the card game. Screen = lobby, table or the drawn card; Overlay reaches people on every
// screen; tile() feeds the home tile. Rules: rules.js (pure). Writes: logic.js.
import { useEffect, useRef, useState } from 'react'
import { useParty } from '../../lib/store.js'
import { Empty, Screen, Spinner, toast } from '../../ui/index.jsx'
import { gameOf } from './logic.js'
import { CARDS } from './rules.js'
import { useNow } from './hooks.js'
import { Lobby, Table } from './table.jsx'
import { Moment } from './moment.jsx'
import { LegendSheet, ScoreSheet } from './sheets.jsx'
import './game.css'

export { Overlay } from './overlay.jsx'
export { tile } from './tile.js'

export default function GameScreen() {
  const party = useParty()
  const g = gameOf(party)
  const playing = g?.status === 'playing'
  const now = useNow(playing, 1000)
  const [sheet, setSheet] = useState(null) // 'score' | 'legend'

  // tell people on this screen when the deck ran out and a new one was shuffled
  const deckNo = playing ? g.deckNo : null
  const gameId = playing ? g.gameId : null
  const seen = useRef({ gameId: null, deckNo: null })
  useEffect(() => {
    const prev = seen.current
    if (gameId && prev.gameId === gameId && prev.deckNo != null && deckNo > prev.deckNo) {
      toast('Deste bitti, yenisi karıldı. King sayacı ve mate’ler sıfırlandı.', { ms: 4200 })
    }
    seen.current = { gameId, deckNo }
  }, [gameId, deckNo])

  if (!party.ready) {
    return (
      <Screen title="Kings">
        <div className="gm-loading">
          <Spinner />
        </div>
      </Screen>
    )
  }
  if (!party.me) {
    return (
      <Screen title="Kings">
        <Empty icon="🎄" title="Önce partiye katıl">
          Adını yazınca masada yerin hazır.
        </Empty>
      </Screen>
    )
  }

  const openScore = () => setSheet('score')
  const openLegend = () => setSheet('legend')

  return (
    <>
      {!playing ? (
        <Lobby party={party} onScore={openScore} onLegend={openLegend} />
      ) : g.card && CARDS[g.card.rank] ? (
        <Moment key={g.card.id} party={party} g={g} now={now} />
      ) : (
        <Table party={party} g={g} now={now} onScore={openScore} onLegend={openLegend} />
      )}
      <ScoreSheet open={sheet === 'score'} onClose={() => setSheet(null)} party={party} />
      <LegendSheet open={sheet === 'legend'} onClose={() => setSheet(null)} />
    </>
  )
}
