import { useState } from 'react'
import { navigate } from '../../lib/router.js'
import { Button, Card, Chip, PlayerPicker, Sheet, Spinner, toast } from '../../ui/index.jsx'
import { ANSWER_MAX, TYPE_LABEL, soloDef, soloWorth } from './pure.js'
import { completeSolo, skipSolo } from './logic.js'
import { useKeyboardInset } from './hooks.js'

const TYPE_TONE = { learn: 'frost', do: 'pine', auto: 'berry' }
const AUTO_GO = {
  photo: { route: 'photos', label: 'Fotoğraf çek' },
  quote: { route: 'quotes', label: 'Cümleyi yaz' },
  draw: { route: 'game', label: "Kings'e git" },
}

function askOf(mission) {
  return soloDef(mission)?.ask || (mission?.data?.type === 'learn' ? 'answer' : null)
}

/** My one active solo mission, or the reason there is none. */
export function SoloCard({ solo, players, playersById, onAsk, onDone }) {
  const mission = solo.current
  // what is in flight, remembered per mission: when the next one arrives the buttons are free again
  const [pending, setPending] = useState(null) // { id, what: done | skip }
  const busy = pending && pending.id === mission?.id ? pending.what : null
  const setBusy = (what) => setPending(what ? { id: mission?.id, what } : null)

  if (!mission) {
    if (solo.supply === 'exhausted') {
      return (
        <Card tone="flat" className="ms-solo ms-solo--empty">
          <span className="t-label">Görevin</span>
          <h2 className="t-h2">Görevlerin bitti</h2>
          <p className="t-muted">Havuzdaki her şeyi gördün. Bu gecelik senden bu kadar, tadını çıkar.</p>
        </Card>
      )
    }
    if (solo.supply === 'waiting') {
      return (
        <Card tone="flat" className="ms-solo ms-solo--empty">
          <span className="t-label">Görevin</span>
          <h2 className="t-h2">Biraz daha kalabalık bekliyoruz</h2>
          <p className="t-muted">Yeni görevler başka misafirler gelince açılır.</p>
        </Card>
      )
    }
    return (
      <Card className="ms-solo ms-solo--wait">
        <Spinner />
        <p className="t-muted">Yeni görevin geliyor…</p>
      </Card>
    )
  }

  const type = mission.data?.type || 'do'
  const worth = soloWorth(mission)
  const ask = askOf(mission)
  const go = type === 'auto' ? AUTO_GO[mission.data?.auto] : null
  const targetId = mission.data?.targetId
  const targetGone = targetId && !players.some((p) => p.id === targetId)

  const finish = async () => {
    if (ask) return onAsk()
    if (busy) return undefined
    setBusy('done')
    try {
      onDone(await completeSolo(mission.id))
    } catch (err) {
      toast(err.message, { tone: 'error' })
      setBusy(null)
    }
    return undefined
  }

  const swap = async () => {
    if (busy) return
    setBusy('skip')
    try {
      await skipSolo(mission.id)
    } catch (err) {
      toast(err.message, { tone: 'error' })
      setBusy(null)
    }
  }

  return (
    <Card className="ms-solo" key={mission.id}>
      <div className="row-between">
        <span className="t-label">Görevin</span>
        <span className="row" style={{ '--gap': '6px' }}>
          <Chip tone={TYPE_TONE[type]}>{TYPE_LABEL[type] || 'Görev'}</Chip>
          <Chip tone="gold">+{worth}</Chip>
        </span>
      </div>
      <h2 className="ms-solo__title">{mission.title}</h2>
      {mission.detail && <p className="t-small t-muted">{mission.detail}</p>}
      {go && <p className="t-small t-muted">Ekleyince kendiliğinden tamamlanır.</p>}
      {targetGone && (
        <p className="t-small t-muted">
          {playersById[targetId]?.name || 'Bu kişi'} partiden ayrılmış. Değiştir, yenisi gelsin.
        </p>
      )}
      <div className="ms-solo__actions">
        {go ? (
          <Button className="grow" onClick={() => navigate(go.route)}>
            {go.label}
          </Button>
        ) : (
          <Button className="grow" loading={busy === 'done'} disabled={busy === 'skip'} onClick={finish}>
            Tamamladım
          </Button>
        )}
        <Button variant="secondary" loading={busy === 'skip'} disabled={busy === 'done'} onClick={swap}>
          Değiştir
        </Button>
      </div>
    </Card>
  )
}

/**
 * Collects what the mission asks for (a short answer, or who was involved), then completes it.
 * Mounted only while open and keyed by mission, so it always starts empty.
 */
export function DoneSheet({ mission, players, meId, onClose, onDone }) {
  const [answer, setAnswer] = useState('')
  const [who, setWho] = useState([])
  const [saving, setSaving] = useState(false)
  const inset = useKeyboardInset()

  const def = soloDef(mission)
  const ask = askOf(mission)
  const worth = soloWorth(mission)
  const many = ask === 'many'
  const text = answer.trim()
  const canSave = ask === 'answer' ? text.length > 0 : true

  const save = async (e) => {
    e?.preventDefault()
    if (!canSave || saving) return
    setSaving(true)
    try {
      const row = await completeSolo(mission.id, { answer: text, withIds: who })
      onDone(row)
    } catch (err) {
      toast(err.message, { tone: 'error' })
      setSaving(false)
    }
  }

  return (
    <Sheet open onClose={saving ? undefined : onClose} title={mission.title}>
      <form className="stack" style={{ '--gap': '14px', paddingBottom: inset }} onSubmit={save}>
        {ask === 'answer' ? (
          <>
            <label className="t-label" htmlFor="ms-answer">
              {def?.askLabel || 'Ne öğrendin?'}
            </label>
            <input
              id="ms-answer"
              className="kn-input"
              value={answer}
              maxLength={ANSWER_MAX}
              placeholder="Kısa cevap"
              autoComplete="off"
              autoCapitalize="sentences"
              enterKeyHint="done"
              onChange={(e) => setAnswer(e.target.value)}
            />
            <p className="t-small t-faint">Cevaplar gece sonu özetinde görünebilir.</p>
          </>
        ) : (
          <>
            <span className="t-label">{def?.askLabel || 'Kiminle?'}</span>
            <PlayerPicker
              players={players}
              multiple={many}
              value={many ? who : who[0] || null}
              onChange={(v) => setWho(many ? v : v ? [v] : [])}
              exclude={[meId]}
            />
            <p className="t-small t-faint">Listede yoksa boş geç, sorun değil.</p>
          </>
        )}
        <div className="ms-sheet-foot">
          <Button block size="lg" type="submit" disabled={!canSave} loading={saving}>
            Tamamla · +{worth}
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
