import { useEffect, useMemo, useRef, useState } from 'react'
import { Avatar, Button, Card, Chip, PlayerPicker, Sheet, Spinner, toast, haptic } from '../../ui/index.jsx'
import { MAX_MISSES, MISS_COOLDOWN_MS, guessExclude } from './pure.js'
import { guessPair } from './logic.js'
import { clockText, useCountdown } from './hooks.js'

const cx = (...parts) => parts.filter(Boolean).join(' ')

/**
 * The secret word. It is only in the DOM while a finger is on the panel, so a glance at the
 * phone (or a screenshot of the resting screen) gives nothing away.
 */
function HoldWord({ word }) {
  const [held, setHeld] = useState(false)
  const everShown = useRef(false)

  useEffect(() => {
    const hide = () => setHeld(false)
    window.addEventListener('blur', hide)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('blur', hide)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])

  const show = () => {
    setHeld(true)
    haptic(everShown.current ? 8 : [10, 30, 20])
    everShown.current = true
  }
  const hide = () => setHeld(false)

  const size = word.length <= 7 ? 52 : word.length <= 10 ? 44 : word.length <= 13 ? 36 : 31
  return (
    <button
      type="button"
      className={cx('ms-hold', held && 'is-held')}
      aria-label="Gizli kelimeni görmek için basılı tut"
      onPointerDown={(e) => {
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          /* older browsers: pointerleave below covers it */
        }
        show()
      }}
      onPointerUp={hide}
      onPointerCancel={hide}
      onPointerLeave={hide}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) show()
      }}
      onKeyUp={hide}
      onBlur={hide}
    >
      {held ? (
        <>
          <span className="ms-hold__word" style={{ fontSize: size }}>
            {word}
          </span>
          <span className="ms-hold__cap">Bırakınca gizlenir</span>
        </>
      ) : (
        <>
          <span className="ms-hold__dots" aria-hidden="true">
            •••••
          </span>
          <span className="ms-hold__cap">Göstermek için basılı tut</span>
        </>
      )}
    </button>
  )
}

function HostStart({ label, starting, onStart, variant = 'secondary' }) {
  return (
    <div className="ms-host">
      <Button block variant={variant} loading={starting} onClick={onStart}>
        {label}
      </Button>
      <span className="t-tiny t-faint">Bu düğmeyi sadece ev sahibi görür</span>
    </div>
  )
}

/** The hero of the page. pair.state: none | dealing | out | active | found */
export function PairCard({ pair, progress, players, playersById, isHost, starting, onGuess, onStart }) {
  const wait = useCountdown(pair.state === 'active' ? pair.miss.until : 0)
  const tally = progress.found > 0 ? `${progress.found}/${progress.groups} eş buluştu` : null

  if (pair.state === 'none') {
    return (
      <>
        <Card tone="night" className="ms-pair">
          <span className="t-label">Eşini bul</span>
          <h2 className="t-title">{isHost ? 'Eş turu senin elinde' : 'Eş turu ev sahibi başlatınca açılacak'}</h2>
          <p className="t-muted">
            Herkese gizli bir kelime düşer. Aynı kelime bir kişide daha vardır: kelimeyi söylemeden, konuşa konuşa
            onu bulursun.
          </p>
        </Card>
        {isHost && <HostStart label="Eş turunu başlat" variant="pine" starting={starting} onStart={onStart} />}
      </>
    )
  }

  let card
  if (pair.state === 'dealing') {
    card = (
      <Card tone="night" className="ms-pair ms-pair--wait">
        <Spinner />
        <p className="t-muted">{pair.round}. tur başladı, kelimeler dağıtılıyor…</p>
      </Card>
    )
  } else if (pair.state === 'out') {
    card = (
      <Card tone="night" className="ms-pair">
        <div className="row-between">
          <span className="t-label">Eşini bul</span>
          {tally && <Chip>{tally}</Chip>}
        </div>
        <h2 className="t-title">Bu tur sen gelmeden başladı</h2>
        <p className="t-muted">Sıradaki turda senin de gizli bir kelimen olacak. O zamana kadar görevin aşağıda.</p>
      </Card>
    )
  } else if (pair.state === 'found') {
    const partner = playersById[pair.partnerId]
    card = (
      <Card tone="gold" className="ms-pair ms-pair--found" key={`found-${pair.round}`}>
        <div className="row-between">
          <span className="ms-eyebrow">Eşini buldun</span>
          <span className="ms-eyebrow">{pair.round}. tur</span>
        </div>
        <div className="ms-found">
          <Avatar player={partner} size={60} />
          <div className="grow">
            <div className="ms-found__name">{partner?.name || 'Eşin'}</div>
            <div className="ms-found__sub">
              {pair.trio ? 'Aynı kelime üçünüzdeydi' : pair.word ? `Kelimeniz: ${pair.word}` : 'Aynı kelime ikinizdeydi'}
            </div>
          </div>
          {pair.points > 0 && <div className="ms-found__pts t-num">+{pair.points}</div>}
        </div>
        <p className="ms-found__foot">{tally ? `${tally} · ` : ''}Yeni turu ev sahibi başlatır.</p>
      </Card>
    )
  } else {
    const miss = pair.miss
    const partnerHere = pair.partnerIds.some((id) => players.some((p) => p.id === id))
    card = (
      <Card tone="aurora" className="ms-pair ms-pair--live" key={`live-${pair.round}`}>
        <div className="row-between">
          <span className="ms-eyebrow">Eşini bul</span>
          <Chip tone="glass">
            {pair.round}. tur{tally ? ` · ${tally}` : ''}
          </Chip>
        </div>
        <HoldWord key={pair.round} word={pair.word} />
        <p className="ms-pair__rule">
          {pair.trio ? 'Bu kelime üç kişide: ikisinden birini bulman yeter.' : 'Aynı kelime bir kişide daha var.'} Kelimeyi
          söylemek ve telefon göstermek yok. İpucu ver, soru sor.
        </p>
        {!partnerHere ? (
          <p className="ms-pair__note">Eşin partiden ayrılmış görünüyor. Sıradaki turu bekle.</p>
        ) : miss.locked ? (
          <p className="ms-pair__note">Tahmin hakkın bitti. Eşin seni hâlâ bulabilir.</p>
        ) : (
          <>
            <Button block size="lg" disabled={wait > 0} onClick={onGuess}>
              {wait > 0 ? `Tekrar dene · ${clockText(wait)}` : 'Buldum'}
            </Button>
            {miss.count > 0 && (
              <p className="ms-pair__note">
                {miss.left} tahmin hakkın kaldı ({MAX_MISSES} üzerinden)
              </p>
            )}
          </>
        )}
      </Card>
    )
  }

  return (
    <>
      {card}
      {isHost && pair.state !== 'dealing' && (
        <HostStart label="Yeni eş turu başlat" starting={starting} onStart={onStart} />
      )}
    </>
  )
}

/**
 * "Buldum": pick the person. Choosing and confirming are two taps on purpose.
 * Mounted only while open, so every opening starts with nobody selected.
 */
export function GuessSheet({ party, pair, onClose, onResult }) {
  const [pick, setPick] = useState(null)
  const [busy, setBusy] = useState(false)
  const { players, missions, me } = party
  const exclude = useMemo(() => guessExclude({ players, missions, me }, pair), [players, missions, me, pair])

  // someone I had selected may get matched (and leave the list) while the sheet is open
  const picked = pick && !exclude.includes(pick) ? players.find((p) => p.id === pick) : null
  const left = pair.miss?.left ?? MAX_MISSES

  const submit = async () => {
    if (!picked || busy) return
    setBusy(true)
    try {
      onResult(await guessPair(picked.id))
    } catch (err) {
      toast(err.message, { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open onClose={busy ? undefined : onClose} title="Eşin kim?">
      <div className="stack" style={{ '--gap': '14px' }}>
        <p className="t-small t-muted">
          Emin olunca seç. Yanlış kişi 1 yudum, sonra {Math.round(MISS_COOLDOWN_MS / 1000)} saniye bekleme. {left} tahmin
          hakkın var.
        </p>
        <PlayerPicker players={players} value={picked?.id || null} onChange={setPick} exclude={exclude} />
        <div className="ms-sheet-foot">
          <Button block size="lg" disabled={!picked} loading={busy} onClick={submit}>
            {picked ? `${picked.name} · eminim` : 'Birini seç'}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

export function MissSheet({ open, result, onClose }) {
  const left = result?.left ?? 0
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="ms-result">
        <div className="ms-result__icon" aria-hidden="true">
          🙈
        </div>
        <h2 className="t-title">Yanlış kişi · 1 yudum</h2>
        <p className="t-muted">
          {left > 0
            ? `${Math.round(MISS_COOLDOWN_MS / 1000)} saniye sonra tekrar deneyebilirsin. ${left} tahmin hakkın kaldı.`
            : 'Tahmin hakkın bitti. Eşin seni hâlâ bulabilir, konuşmaya devam.'}
        </p>
        <Button block size="lg" variant="berry" onClick={onClose}>
          İçtim, tamam
        </Button>
      </div>
    </Sheet>
  )
}
