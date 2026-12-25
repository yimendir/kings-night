// Duydum: write down a sentence you overheard. Everything stays sealed until Wrapped opens.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useParty, api, serverNow } from '../../lib/store.js'
import { Screen, Button, Card, Avatar, Segment, Sheet, Empty, Spinner, toast, haptic } from '../../ui/index.jsx'
import { NAME_MAX, TEXT_MAX, accentFor, ago, cleanText, friendlyError, quoteCounts, resolveSaidBy } from './logic.js'
import './quotes.css'

const SEND_TIMEOUT_MS = 20000

// What is being written survives leaving the screen (and the screen being rebuilt).
const draft = { text: '', who: 'none', custom: '' }

function cx(...parts) {
  return parts.filter(Boolean).join(' ')
}

/** Home tile: total caught tonight, and how many of them are mine. */
export function tile(party) {
  const quotes = party?.quotes || []
  const { total, mine } = quoteCounts(quotes, party?.me?.id)
  let subtitle = 'Bir şey duydun mu?'
  if (party?.party?.wrapped_open) subtitle = total ? 'Perde açıldı, hepsini oku' : 'Perde açıldı'
  else if (mine) subtitle = `${mine} cümle senden`
  return total ? { badge: total, subtitle } : { subtitle }
}

/** The server clock, read fresh on every render, with a slow tick so "5 dk önce" keeps moving. */
function useNow(everyMs = 20000) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), everyMs)
    return () => window.clearInterval(timer)
  }, [everyMs])
  return serverNow()
}

// ---------------------------------------------------------------- composer

function Composer({ me, players }) {
  const [text, setText] = useState(draft.text)
  const [who, setWho] = useState(draft.who) // 'none' | 'custom' | player id
  const [custom, setCustom] = useState(draft.custom)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [flash, setFlash] = useState(0)
  const area = useRef(null)
  const sending = useRef(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    draft.text = text
    draft.who = who
    draft.custom = custom
  }, [text, who, custom])

  // The pad grows with the sentence.
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 340)}px`
  }, [text])

  useEffect(() => {
    if (!flash) return undefined
    const timer = window.setTimeout(() => setFlash(0), 1700)
    return () => window.clearTimeout(timer)
  }, [flash])

  const body = cleanText(text)
  const speaker = players.some((p) => p.id === who) || who === 'custom' ? who : 'none'
  const saidBy = resolveSaidBy(speaker, custom, players)
  const canSend = !!me && body.length > 0 && !busy

  /** The quote is on the server: clear the pad, unless something new was typed in the meantime. */
  const landed = (sent) => {
    const untouched = cleanText(draft.text) === sent
    if (untouched) {
      draft.text = ''
      draft.who = 'none'
      draft.custom = ''
    }
    if (!alive.current) return
    if (untouched) {
      setText('')
      setWho('none')
      setCustom('')
    }
    setError('')
    setFlash((n) => n + 1)
    haptic(18)
  }

  const send = async () => {
    if (sending.current || !body) return
    if (!me) {
      toast('Önce partiye katıl', { tone: 'error' })
      return
    }
    sending.current = true
    setBusy(true)
    setError('')
    const sent = body
    let request
    let timer
    try {
      request = api.addQuote({ text: sent, saidBy })
      const slow = new Promise((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('slow')), SEND_TIMEOUT_MS)
      })
      await Promise.race([request, slow])
      landed(sent)
    } catch (err) {
      if (err?.message === 'slow') {
        // It may still arrive: if it does, tidy up then.
        request.then(
          () => landed(sent),
          () => {},
        )
        if (alive.current) setError('Bağlantı çok yavaş. Yazdığın burada duruyor: aşağıda görünmezse tekrar gönder.')
        toast('Bağlantı çok yavaş, yazdığın duruyor', { tone: 'error', ms: 4000 })
      } else {
        const why = friendlyError(err)
        if (alive.current) setError(`Gitmedi (${why}). Yazdığın burada duruyor, tekrar dene.`)
        toast('Gitmedi, yazdığın duruyor', { tone: 'error', ms: 4000 })
      }
    } finally {
      window.clearTimeout(timer)
      sending.current = false
      if (alive.current) setBusy(false)
    }
  }

  const left = TEXT_MAX - text.length

  return (
    <section className="qt-composer">
      <label className="kn-card kn-card--berry qt-pad">
        <span className="qt-pad__mark" aria-hidden="true">
          “
        </span>
        <textarea
          ref={area}
          className="qt-pad__area"
          rows={3}
          value={text}
          maxLength={TEXT_MAX}
          placeholder={me ? 'Ne duydun? Dedikoduyu buraya yaz' : 'Yazmak için önce partiye katıl'}
          aria-label="Duyduğun cümle"
          disabled={!me}
          readOnly={busy}
          autoCapitalize="sentences"
          onChange={(e) => {
            setText(e.target.value)
            if (error) setError('')
          }}
        />
        <span className="qt-pad__foot">
          <span>{saidBy ? `— ${saidBy}` : 'Kelimesi kelimesine yaz, tadı orada'}</span>
          <span className={cx('qt-pad__count t-num', left <= 20 && 'qt-pad__count--low')}>
            {text.length}/{TEXT_MAX}
          </span>
        </span>
        {flash > 0 && (
          <span key={flash} className="qt-pad__done" role="status">
            ✓ Yakalandı
          </span>
        )}
      </label>

      <div className="qt-who">
        <div className="t-label">Kim dedi?</div>
        <div className="qt-who__row" role="group" aria-label="Kim dedi?">
          <button
            type="button"
            className="qt-who__item"
            aria-pressed={speaker === 'none'}
            onClick={() => setWho('none')}
          >
            <span className="qt-who__ring">
              <span className="qt-who__icon">🤫</span>
            </span>
            <span className="qt-who__name">Söylemem</span>
          </button>
          <button
            type="button"
            className="qt-who__item"
            aria-pressed={speaker === 'custom'}
            onClick={() => setWho('custom')}
          >
            <span className="qt-who__ring">
              <span className="qt-who__icon">✍️</span>
            </span>
            <span className="qt-who__name">Başka biri</span>
          </button>
          {players.map((p) => (
            <button
              key={p.id}
              type="button"
              className="qt-who__item"
              aria-pressed={speaker === p.id}
              onClick={() => setWho(speaker === p.id ? 'none' : p.id)}
            >
              <span className="qt-who__ring">
                <Avatar player={p} size={46} />
              </span>
              <span className="qt-who__name">{p.name}</span>
            </button>
          ))}
        </div>
        {speaker === 'custom' && (
          <input
            className="kn-input"
            value={custom}
            maxLength={NAME_MAX}
            placeholder="Kim dedi? Adını yaz"
            aria-label="Söyleyenin adı"
            autoComplete="off"
            autoCapitalize="words"
            enterKeyHint="done"
            autoFocus
            onChange={(e) => setCustom(e.target.value)}
          />
        )}
      </div>

      {error && (
        <p className="qt-error" role="alert">
          {error}
        </p>
      )}

      <Button size="lg" block loading={busy} disabled={!canSend} onClick={send}>
        Yakaladım
      </Button>
    </section>
  )
}

// ---------------------------------------------------------------- lists

function MyQuotes({ quotes, now, onDelete }) {
  if (!quotes.length) {
    return <p className="qt-hint t-small t-muted">Daha bir şey yazmadın. Kulağın açık olsun.</p>
  }
  return (
    <section className="qt-section">
      <div className="t-label">Senin yakaladıkların · {quotes.length}</div>
      <div className="kn-list">
        {quotes.map((q) => (
          <div key={q.id} className="kn-list__row qt-mine">
            <div className="grow">
              <div className="qt-mine__text">{q.text}</div>
              <div className="qt-mine__meta">
                {q.said_by ? `${q.said_by} · ` : ''}
                {ago(q.created_at, now)}
              </div>
            </div>
            <button type="button" className="qt-del" aria-label="Bu cümleyi sil" onClick={() => onDelete(q.id)}>
              🗑️
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}

function QuoteCard({ quote, catcher, when, canDelete, onDelete }) {
  return (
    <Card className="qt-card">
      <span className={`qt-card__mark qt-card__mark--${accentFor(quote.id)}`} aria-hidden="true">
        “
      </span>
      <p className="qt-card__text">{quote.text}</p>
      {quote.said_by && <div className="qt-card__said">— {quote.said_by}</div>}
      <div className="qt-card__foot">
        <Avatar player={catcher} size={26} />
        <span className="grow qt-card__catcher">
          {catcher?.name || 'Biri'} yakaladı · {when}
        </span>
        {canDelete && (
          <button type="button" className="qt-del" aria-label="Bu cümleyi sil" onClick={() => onDelete(quote.id)}>
            🗑️
          </button>
        )}
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------- the screen

export default function QuotesScreen() {
  const { ready, status, party, me, players, playersById, quotes, isHost } = useParty()
  const now = useNow()
  const [tab, setTab] = useState('all')
  const [confirmId, setConfirmId] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const meId = me?.id ?? null
  const mine = useMemo(() => (meId == null ? [] : quotes.filter((q) => q.player_id === meId)), [quotes, meId])

  if (!ready) {
    return (
      <Screen title="Overheard">
        {status === 'error' ? (
          <Empty icon="📡" title="Bağlanamadık">
            <p>Bağlantını kontrol et, sonra tekrar dene.</p>
            <Button variant="secondary" className="qt-gap" onClick={() => api.refresh()}>
              Tekrar dene
            </Button>
          </Empty>
        ) : status === 'not_found' ? (
          <Empty icon="🔎" title="Parti bulunamadı">
            QR kodu tekrar okut.
          </Empty>
        ) : (
          <div className="qt-loading">
            <Spinner />
            <span className="t-small t-muted">Açılıyor</span>
          </div>
        )}
      </Screen>
    )
  }

  // Sealed until the host opens Wrapped. The host gets no early look here either.
  const revealed = !!party?.wrapped_open
  const total = quotes.length
  const confirmQuote = confirmId == null ? null : quotes.find((q) => q.id === confirmId) || null

  const removeQuote = async () => {
    if (confirmId == null || deleting) return
    setDeleting(true)
    try {
      await api.deleteQuote(confirmId)
      setConfirmId(null)
      toast('Silindi')
    } catch (err) {
      toast(`Silinemedi: ${friendlyError(err)}`, { tone: 'error' })
    } finally {
      setDeleting(false)
    }
  }

  const writing = !revealed || tab === 'write'

  return (
    <Screen
      title="Overheard"
      subtitle={revealed ? `Perde açıldı · ${total} cümle` : 'Dedikoduları buraya yaz, gece sonunda açılır'}
    >
      {revealed && (
        <Segment
          options={[
            { value: 'all', label: `Hepsi · ${total}` },
            { value: 'write', label: 'Yaz' },
          ]}
          value={tab}
          onChange={setTab}
        />
      )}

      {revealed && tab === 'all' && (
        <>
          <Card tone="aurora" className="qt-open">
            <div className="t-label qt-open__label">Perde açıldı</div>
            <div className="t-title">
              {total ? `Bu gece ${total} cümle yakalandı` : 'Bu gece kimse bir şey yakalamamış'}
            </div>
            {total > 0 && <p className="qt-open__text">Kim dedi, kim yakaladı: hepsi burada.</p>}
          </Card>
          {total === 0 ? (
            <Empty icon="🤐" title="Liste boş">
              Hâlâ geç değil: “Yaz”a geç, ilkini sen yakala.
            </Empty>
          ) : (
            <div className="qt-list">
              {quotes.map((q) => (
                <QuoteCard
                  key={q.id}
                  quote={q}
                  catcher={playersById[q.player_id]}
                  when={ago(q.created_at, now)}
                  canDelete={isHost || (meId != null && q.player_id === meId)}
                  onDelete={setConfirmId}
                />
              ))}
            </div>
          )}
        </>
      )}

      {writing && (
        <>
          <Composer me={me} players={players} />

          {revealed ? (
            <p className="qt-hint t-small t-muted">Perde açık: yeni yazdığın herkese hemen görünür.</p>
          ) : (
            <Card tone="night" className="qt-stat">
              <div className="qt-stat__line">
                {total === 0 ? (
                  'Henüz kimse bir şey yakalamadı'
                ) : (
                  <>
                    Bu gece <span className="qt-stat__num t-num">{total}</span> cümle yakalandı
                  </>
                )}
              </div>
              <p className="t-small t-muted">
                🔒 Hepsi gece sonunda Wrapped&apos;da açılır. O zamana kadar burada sadece kendi yazdıklarını
                görürsün.
              </p>
            </Card>
          )}

          <MyQuotes quotes={mine} now={now} onDelete={setConfirmId} />
        </>
      )}

      <Sheet open={!!confirmQuote} onClose={() => !deleting && setConfirmId(null)} title="Bu cümle silinsin mi?">
        <div className="qt-sheet">
          {confirmQuote && <p className="qt-sheet__quote">“{confirmQuote.text}”</p>}
          <Button variant="danger" block loading={deleting} onClick={removeQuote}>
            Sil
          </Button>
          <Button variant="ghost" block disabled={deleting} onClick={() => setConfirmId(null)}>
            Vazgeç
          </Button>
        </div>
      </Sheet>
    </Screen>
  )
}
