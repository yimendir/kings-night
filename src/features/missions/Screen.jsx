import { useEffect, useMemo, useState } from 'react'
import { useParty, serverNow } from '../../lib/store.js'
import { navigate } from '../../lib/router.js'
import { Screen, Button, Empty, Sheet, Spinner, toast, haptic, celebrate } from '../../ui/index.jsx'
import { DEALING_GRACE_MS, leaderboard, myHistory, pairView, roundProgress, soloView } from './pure.js'
import { startPairRound } from './logic.js'
import { useTend } from './hooks.js'
import { PairCard, GuessSheet, MissSheet } from './Pair.jsx'
import { SoloCard, DoneSheet } from './Solo.jsx'
import { PointsCard, BoardSheet, History } from './Board.jsx'

export default function MissionsScreen() {
  const party = useParty()
  const { ready, me, isHost, players, playersById, missions, events, docs } = party
  const [sheet, setSheet] = useState(null) // miss | board | round
  const [doneFor, setDoneFor] = useState(null) // id of the solo mission whose "done" sheet is open
  const [guessRound, setGuessRound] = useState(0) // the round the "found them" sheet was opened in
  const [missed, setMissed] = useState(null)
  const [starting, setStarting] = useState(false)
  const [graceOver, setGraceOver] = useState(0) // round whose "dealing" grace has run out

  // Dealing normally happens in <Overlay>; doing it here too costs nothing and keeps this page
  // working on its own.
  useTend(party)

  const pairsDoc = docs.pairs
  const pair = useMemo(() => {
    const view = pairView({ me, missions, events, docs: { pairs: pairsDoc } }, serverNow())
    return view.state === 'dealing' && graceOver === view.round ? { ...view, state: 'out' } : view
  }, [me, missions, events, pairsDoc, graceOver])
  const progress = useMemo(() => roundProgress(missions, events, pair.round), [missions, events, pair.round])
  const solo = useMemo(() => soloView({ me, players, missions }), [me, players, missions])
  const board = useMemo(() => leaderboard(players, missions), [players, missions])
  const history = useMemo(() => (me ? myHistory(missions, me.id) : []), [missions, me])

  // "dealing" turns into "this round started without you" by the clock alone
  useEffect(() => {
    if (pair.state !== 'dealing') return undefined
    const round = pair.round
    const t = window.setTimeout(() => setGraceOver(round), DEALING_GRACE_MS)
    return () => window.clearTimeout(t)
  }, [pair.state, pair.round])

  // closes by itself when my partner finds me, or a new round begins, while it is open
  const guessing = pair.state === 'active' && guessRound === pair.round

  if (!ready) {
    return (
      <Screen title="Görevim">
        <div className="ms-center">
          <Spinner />
        </div>
      </Screen>
    )
  }
  if (!me) {
    return (
      <Screen title="Görevim">
        <Empty icon="🎄" title="Önce partiye katıl">
          Görevler sana özel. Adını yaz, hemen gelsin.
        </Empty>
        <Button block onClick={() => navigate('home')}>
          Ana ekrana dön
        </Button>
      </Screen>
    )
  }

  const mine = board.find((row) => row.player.id === me.id)

  const start = async () => {
    if (starting) return
    setStarting(true)
    try {
      const res = await startPairRound()
      if (res.ok) {
        haptic(20)
        toast(`${res.round}. eş turu başladı · ${res.pairs.length} eş`, { tone: 'success' })
      } else {
        toast(res.message || 'Tur başlatılamadı, tekrar dene')
      }
      setSheet(null)
    } catch (err) {
      toast(err.message, { tone: 'error' })
    } finally {
      setStarting(false)
    }
  }

  const onGuessResult = (res) => {
    setGuessRound(0)
    if (res.result === 'found') {
      celebrate()
      haptic([30, 50, 30, 50, 60])
    } else if (res.result === 'miss') {
      haptic(70)
      setMissed(res)
      setSheet('miss')
    } else if (res.result === 'cooldown') {
      toast('Biraz bekle, sonra tekrar dene')
    } else if (res.result === 'locked') {
      toast('Bu turda tahmin hakkın bitti')
    }
  }

  const onSoloDone = (row) => {
    setDoneFor(null)
    if (row?.status !== 'done') return
    celebrate({ count: 45 })
    haptic([14, 40, 14])
    toast(`Görev tamam · +${row.points || 0} puan`, { tone: 'success' })
  }

  return (
    <Screen title="Görevim" subtitle="Sana özel · telefonunu kimseye gösterme">
      <PairCard
        pair={pair}
        progress={progress}
        players={players}
        playersById={playersById}
        isHost={isHost}
        starting={starting}
        onGuess={() => setGuessRound(pair.round)}
        onStart={() => (pair.round > 0 ? setSheet('round') : start())}
      />

      <SoloCard solo={solo} players={players} playersById={playersById} onAsk={() => setDoneFor(solo.current?.id ?? null)} onDone={onSoloDone} />

      <PointsCard row={mine} total={board.length} onOpen={() => setSheet('board')} />

      <History list={history} events={events} meId={me.id} playersById={playersById} round={pair.round} />

      {guessing && <GuessSheet party={party} pair={pair} onClose={() => setGuessRound(0)} onResult={onGuessResult} />}
      <MissSheet open={sheet === 'miss'} result={missed} onClose={() => setSheet(null)} />
      {/* tied to one mission: when it is done and the next one is dealt, the sheet does not reopen */}
      {solo.current && doneFor === solo.current.id && (
        <DoneSheet
          key={solo.current.id}
          mission={solo.current}
          players={players}
          meId={me.id}
          onClose={() => setDoneFor(null)}
          onDone={onSoloDone}
        />
      )}
      <BoardSheet open={sheet === 'board'} rows={board} meId={me.id} onClose={() => setSheet(null)} />

      <Sheet open={sheet === 'round'} onClose={starting ? undefined : () => setSheet(null)} title="Yeni eş turu başlasın mı?">
        <div className="stack" style={{ '--gap': '14px' }}>
          <p className="t-muted">
            Herkese yeni bir gizli kelime gider.
            {progress.groups > progress.found
              ? ` ${pair.round}. turda ${progress.groups - progress.found} eş daha birbirini bulamadı: onların turu burada biter.`
              : ` ${pair.round}. turda herkes eşini buldu.`}
          </p>
          <Button block size="lg" variant="pine" loading={starting} onClick={start}>
            Başlat
          </Button>
          <Button block variant="ghost" disabled={starting} onClick={() => setSheet(null)}>
            Vazgeç
          </Button>
        </div>
      </Sheet>
    </Screen>
  )
}
