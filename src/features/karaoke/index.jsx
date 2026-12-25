// Karaoke screen, overlay and home tile. See logic.js for the data model.
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, serverNow, useParty, useSignal } from '../../lib/store.js'
import { navigate, useRoute } from '../../lib/router.js'
import { Avatar, Button, Chip, Screen, celebrate, haptic, toast } from '../../ui/index.jsx'
import {
  callNext,
  closeVote,
  endSong,
  joinQueue,
  karaokeLink,
  karaokeOf,
  leaderboard,
  leaveQueue,
  perfScore,
  sendMic,
  skipCurrent,
  vote,
} from './logic.js'
import './karaoke.css'

/** Listens to the singer's microphone and turns it into a 0..1 level plus a running show score. */
function useMic(active, perfId) {
  const [state, setState] = useState('idle') // idle | on | denied
  const [level, setLevel] = useState(0)
  const score = useRef({ sum: 0, n: 0, loud: 0, words: 0 })
  const stop = useRef(null)

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      const Ctx = window.AudioContext || window.webkitAudioContext
      const ctx = new Ctx()
      const src = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      src.connect(analyser)
      const buf = new Float32Array(analyser.fftSize)
      let last = 0
      const timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(buf)
        let sq = 0
        for (let i = 0; i < buf.length; i += 1) sq += buf[i] * buf[i]
        const db = 20 * Math.log10(Math.sqrt(sq / buf.length) + 1e-6)
        const lvl = Math.max(0, Math.min(1, (db + 55) / 45))
        score.current.sum += lvl
        score.current.n += 1
        if (lvl > 0.45) score.current.loud += 1
        setLevel(lvl)
        const now = Date.now()
        if (now - last > 280) {
          last = now
          api.signal('kmic', { id: perfId, level: lvl })
        }
      }, 120)
      // Best effort: where the browser can also turn speech into text, count the words it catches.
      // The text itself is never stored or shown.
      let rec = null
      try {
        const Rec = window.SpeechRecognition || window.webkitSpeechRecognition
        if (Rec) {
          rec = new Rec()
          rec.lang = 'tr-TR'
          rec.continuous = true
          rec.interimResults = false
          rec.onresult = (ev) => {
            for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
              if (ev.results[i].isFinal) {
                score.current.words += ev.results[i][0].transcript.trim().split(/\s+/).filter(Boolean).length
              }
            }
          }
          rec.onerror = () => {}
          rec.start()
        }
      } catch {
        rec = null
      }
      stop.current = () => {
        window.clearInterval(timer)
        stream.getTracks().forEach((t) => t.stop())
        ctx.close().catch(() => {})
        try {
          rec?.stop()
        } catch {
          /* already stopped */
        }
      }
      setState('on')
    } catch {
      setState('denied')
    }
  }

  useEffect(() => {
    if (active) return undefined
    stop.current?.()
    stop.current = null
    setState('idle')
    setLevel(0)
    return undefined
  }, [active])

  useEffect(() => () => stop.current?.(), [])

  /** A generous show score: mostly "did you keep singing", a little "how loud". Never below 50. */
  function result() {
    const s = score.current
    if (!s.n) return null
    const presence = s.loud / s.n
    const avg = s.sum / s.n
    const wordy = Math.min(1, s.words / 40)
    return {
      score: Math.round(Math.max(50, Math.min(100, 50 + presence * 28 + avg * 20 + wordy * 14))),
      words: s.words,
    }
  }

  return { state, level, start, result }
}

function Stars({ value, onChange }) {
  return (
    <div className="kr-stars" role="group" aria-label="Puan ver">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" className="kr-star" aria-pressed={value >= n} onClick={() => onChange(n)}>
          ★
        </button>
      ))}
    </div>
  )
}

function Stage({ party, k }) {
  const { me, playersById, events, isHost } = party
  const cur = k.current
  const singer = playersById[cur.playerId]
  const mine = cur.playerId === me.id
  const voting = cur.phase === 'voting'
  const mic = useMic(mine && !voting, cur.id)
  const [remote, setRemote] = useState(0)
  const [claps, setClaps] = useState(0)
  const [burst, setBurst] = useState(0)
  const [stars, setStars] = useState(0)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => serverNow())
  const lastClapSignal = useRef(0)
  const closing = useRef(false)

  const myVote = events.find((e) => e.kind === 'k_vote' && e.ref === cur.id && e.player_id === me.id)
  const live = perfScore(cur.id, events)

  useSignal('kmic', (p) => {
    if (p?.id === cur.id) setRemote(Number(p.level) || 0)
  })
  useSignal('kclap', (p) => {
    if (p?.id === cur.id) setBurst((b) => Math.min(30, b + 1))
  })

  useEffect(() => {
    const t = window.setInterval(() => {
      setNow(serverNow())
      setBurst((b) => Math.max(0, b - 1))
      setRemote((r) => r * 0.8)
    }, 500)
    return () => window.clearInterval(t)
  }, [])

  // The vote closes itself: whichever phone notices first writes, the doc check keeps it to one.
  useEffect(() => {
    if (!voting || closing.current || now < (cur.voteUntil || 0) + 400) return
    closing.current = true
    closeVote(cur.id).catch(() => {
      closing.current = false
    })
  }, [voting, now, cur.id, cur.voteUntil])

  // If the host ended the song, the singer's phone still hands in its mic score.
  const micSent = useRef(false)
  useEffect(() => {
    if (!mine || !voting || micSent.current) return
    micSent.current = true
    const res = mic.result()
    if (res) sendMic(cur.id, res.score, res.words).catch(() => {})
  })

  function clap() {
    setClaps((c) => c + 1)
    setBurst((b) => Math.min(30, b + 1))
    haptic(6)
    const t = Date.now()
    if (t - lastClapSignal.current > 200) {
      lastClapSignal.current = t
      api.signal('kclap', { id: cur.id })
    }
  }

  async function finish() {
    if (busy) return
    setBusy(true)
    try {
      if (mine) {
        const res = mic.result()
        if (res) await sendMic(cur.id, res.score, res.words).catch(() => {})
      }
      await endSong(cur.id)
    } catch {
      toast('Olmadı, tekrar dene', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function sendVote(n) {
    setStars(n)
    try {
      await vote(cur.id, n, claps)
      haptic(12)
    } catch {
      toast('Puanın gitmedi, tekrar dene', { tone: 'error' })
    }
  }

  const level = mine && mic.state === 'on' ? mic.level : remote
  const left = Math.max(0, Math.ceil(((cur.voteUntil || 0) - now) / 1000))

  return (
    <section className="kr-stage">
      <div className="kr-stage__label">{voting ? 'Puanlama' : 'Şu an sahnede'}</div>
      <div className="kr-stage__who">
        <Avatar player={singer} size={64} />
        <div className="grow">
          <div className="kr-stage__name">{singer?.name || 'Biri'}</div>
          <div className="kr-stage__song">{cur.song}</div>
        </div>
      </div>

      {!voting && (
        <a className="kr-video" href={karaokeLink(cur.song)} target="_blank" rel="noopener noreferrer">
          ▶ Sözlü videoyu aç (YouTube)
        </a>
      )}

      {!voting && (
        <>
          <div className="kr-meter" aria-hidden="true">
            <span style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
          <div className="kr-meter kr-meter--clap" aria-hidden="true">
            <span style={{ width: `${Math.round((burst / 30) * 100)}%` }} />
          </div>

          {mine ? (
            <div className="stack" style={{ '--gap': '10px' }}>
              {mic.state === 'idle' && (
                <Button block variant="gold" onClick={mic.start}>
                  🎤 Mikrofonu aç, sahne puanı topla
                </Button>
              )}
              {mic.state === 'on' && <Chip tone="pine">Mikrofon açık · sahne puanın birikiyor</Chip>}
              {mic.state === 'denied' && (
                <p className="t-small t-muted">Mikrofon açılmadı. Sorun değil, puanını salon verecek.</p>
              )}
              <Button block loading={busy} onClick={finish}>
                Şarkım bitti, puanlayın
              </Button>
            </div>
          ) : (
            <button type="button" className="kr-clap" onClick={clap}>
              <span className="kr-clap__icon">👏</span>
              <span>Alkışla{claps ? ` · ${claps}` : ''}</span>
            </button>
          )}
        </>
      )}

      {voting && (
        <div className="stack" style={{ '--gap': '12px' }}>
          {mine ? (
            <p className="kr-stage__note">Salon puanlıyor. {left} sn</p>
          ) : myVote ? (
            <p className="kr-stage__note">Puanın alındı: {myVote.data.stars} yıldız. {left} sn</p>
          ) : (
            <>
              <Stars value={stars} onChange={sendVote} />
              <p className="kr-stage__note">Kaç yıldız? {left} sn</p>
            </>
          )}
          <div className="kr-stage__live">
            {live.voters} oy · ortalama {live.voters ? live.avg.toFixed(1) : '–'}
          </div>
        </div>
      )}

      {isHost && (
        <div className="kr-hostrow">
          {!voting && !mine && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={finish}>
              Şarkıyı bitir
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => skipCurrent(cur.id).catch(() => {})}>
            Puansız geç
          </Button>
        </div>
      )}
    </section>
  )
}

export default function KaraokeScreen() {
  const party = useParty()
  const { me, playersById, events, isHost } = party
  const k = karaokeOf(party)
  const [song, setSong] = useState('')
  const [busy, setBusy] = useState(false)
  const board = useMemo(() => leaderboard(k.history, events), [k.history, events])
  const lastResult = k.history.length ? k.history[k.history.length - 1] : null
  const lastScore = lastResult ? perfScore(lastResult.id, events) : null

  if (!me) return null
  const myEntry = k.queue.find((q) => q.playerId === me.id)
  const upNext = k.queue[0]
  const canStart = !k.current && upNext && (isHost || upNext.playerId === me.id)

  async function add(e) {
    e.preventDefault()
    if (!song.trim() || busy) return
    setBusy(true)
    try {
      const res = await joinQueue(song)
      if (res.ok) {
        setSong('')
        toast('Sıradasın', { tone: 'success' })
      } else toast('Zaten sıradasın')
    } catch {
      toast('Sıraya giremedik, tekrar dene', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function start() {
    try {
      await callNext()
    } catch {
      toast('Başlatamadık, tekrar dene', { tone: 'error' })
    }
  }

  return (
    <Screen title="Karaoke" subtitle="Sen söyle, salon puanlasın">
      {k.current ? (
        <Stage key={k.current.id} party={party} k={k} />
      ) : (
        <section className="kr-stage kr-stage--empty">
          <div className="kr-stage__label">Sahne boş</div>
          {lastResult && lastScore?.voters > 0 && (
            <div className="kr-result">
              <Avatar player={playersById[lastResult.playerId]} size={44} />
              <div className="grow">
                <div className="kr-result__name">{playersById[lastResult.playerId]?.name || 'Biri'}</div>
                <div className="kr-result__song">{lastResult.song}</div>
              </div>
              <div className="kr-result__score">{lastScore.total}</div>
            </div>
          )}
          {canStart ? (
            <Button block variant="gold" onClick={start}>
              {upNext.playerId === me.id ? '🎤 Sahneye çık' : `🎤 ${playersById[upNext.playerId]?.name || 'Sıradaki'} sahneye`}
            </Button>
          ) : (
            <p className="kr-stage__note">
              {upNext
                ? `Sırada ${playersById[upNext.playerId]?.name || 'biri'} var. Şarkıyı televizyonda açın, o sahneye çıksın.`
                : 'Sıraya ilk giren sahneyi açar.'}
            </p>
          )}
        </section>
      )}

      {!myEntry && k.current?.playerId !== me.id && (
        <form className="kr-add" onSubmit={add}>
          <input
            className="kr-add__input"
            value={song}
            maxLength={60}
            placeholder="Hangi şarkıyı söyleyeceksin?"
            enterKeyHint="done"
            onChange={(e) => setSong(e.target.value)}
          />
          <Button type="submit" size="sm" disabled={!song.trim()} loading={busy}>
            Sıraya gir
          </Button>
        </form>
      )}

      <div className="t-label">Sıra · {k.queue.length}</div>
      {k.queue.length === 0 ? (
        <p className="t-small t-muted">Sırada kimse yok. İlk cesur sen ol.</p>
      ) : (
        <div className="kn-list">
          {k.queue.map((q, i) => (
            <div className="kn-list__row" key={q.id}>
              <span className="kr-pos">{i + 1}</span>
              <Avatar player={playersById[q.playerId]} size={36} />
              <span className="grow">
                <span className="kr-row__name">{playersById[q.playerId]?.name || 'Biri'}</span>
                <span className="kr-row__song">{q.song}</span>
              </span>
              <a
                className="kr-row__yt"
                href={karaokeLink(q.song)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Karaoke videosunu YouTube'da aç"
              >
                ▶
              </a>
              {(q.playerId === me.id || isHost) && (
                <button type="button" className="kr-row__x" aria-label="Sıradan çıkar" onClick={() => leaveQueue(q.id).catch(() => {})}>
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {board.length > 0 && (
        <>
          <div className="t-label">Sıralama</div>
          <div className="kn-list">
            {board.map((b, i) => (
              <div className="kn-list__row" key={b.playerId}>
                <span className="kr-pos">{i === 0 ? '👑' : i + 1}</span>
                <Avatar player={playersById[b.playerId]} size={36} />
                <span className="grow">
                  <span className="kr-row__name">{playersById[b.playerId]?.name || 'Biri'}</span>
                  <span className="kr-row__song">
                    {b.song} · {b.avg.toFixed(1)}★ · {b.voters} oy
                  </span>
                </span>
                <span className="kr-score">{b.total}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <p className="t-tiny t-faint">
        Puan 100 üzerinden: salonun yıldızları 70, mikrofonun ölçtüğü sahne enerjisi 20, alkış 10. Müziği televizyondan açın.
      </p>
    </Screen>
  )
}

function verdict(name, s) {
  let line
  if (s.total >= 90) line = `${name} karaokeden ${s.total} puan aldı. Sahneyi kapatabiliriz, daha iyisi gelmez.`
  else if (s.total >= 75) line = `${name} karaokeden ${s.total} puan aldı. Komşular şikâyet etmediyse başarı sayılır.`
  else if (s.total >= 60) line = `${name} karaokeden ${s.total} puan aldı. Şarkı tanınıyordu, bu da bir şey.`
  else line = `${name} karaokeden ${s.total} puan aldı. Cesaret tam puan. Gerisini konuşmayalım.`
  if (s.words > 0) line += ` Mikrofon ${s.words} kelime yakaladı.`
  return line
}

/** On every screen: tell people when someone takes the stage, when to vote, and who just scored. */
export function Overlay() {
  const party = useParty()
  const { route } = useRoute()
  const { me, playersById, events } = party
  const k = karaokeOf(party)
  const seen = useRef(null)
  const [pill, setPill] = useState(null)
  const cur = k.current
  const stamp = cur ? `${cur.id}:${cur.phase}` : `none:${k.history.length}`

  useEffect(() => {
    if (!me) return
    if (seen.current === null) {
      seen.current = stamp
      return
    }
    if (seen.current === stamp) return
    const prev = seen.current
    seen.current = stamp
    if (cur?.phase === 'singing') {
      setPill({ icon: '🎤', text: `${playersById[cur.playerId]?.name || 'Biri'} sahnede: ${cur.song}`, strong: false })
    } else if (cur?.phase === 'voting' && cur.playerId !== me.id) {
      haptic([20, 60, 20])
      setPill({ icon: '⭐', text: `${playersById[cur.playerId]?.name || 'Biri'} bitirdi. Puan ver`, strong: true })
    } else if (!cur && prev.endsWith(':voting')) {
      const last = k.history[k.history.length - 1]
      if (last) {
        const s = perfScore(last.id, events)
        if (last.playerId === me.id && s.voters) celebrate()
        if (s.voters) {
          api
            .addEvent({
              kind: 'santa',
              playerId: null,
              data: { text: verdict(playersById[last.playerId]?.name || 'Biri', s) },
              onceKey: `santa:k:${last.id}`,
            })
            .catch(() => {})
        }
        setPill({ icon: '🏆', text: `${playersById[last.playerId]?.name || 'Biri'}: ${s.total} puan`, strong: false })
      }
    }
  }, [stamp, me, cur, playersById, k.history, events])

  useEffect(() => {
    if (!pill) return undefined
    const t = window.setTimeout(() => setPill(null), pill.strong ? 12000 : 6000)
    return () => window.clearTimeout(t)
  }, [pill])

  if (!pill || route === 'karaoke') return null
  return (
    <button
      type="button"
      className={`kr-pill${pill.strong ? ' kr-pill--strong' : ''}`}
      onClick={() => {
        setPill(null)
        navigate('karaoke')
      }}
    >
      <span>{pill.icon}</span>
      <span className="kr-pill__text">{pill.text}</span>
      <span className="kr-pill__go">Aç</span>
    </button>
  )
}

export function tile(party) {
  const { me, playersById } = party
  const k = karaokeOf(party)
  if (k.current) {
    const name = playersById[k.current.playerId]?.name || 'Biri'
    if (k.current.phase === 'voting' && k.current.playerId !== me?.id) {
      return { subtitle: `${name} bitirdi. Puan ver`, badge: 'oy', highlight: true }
    }
    return { subtitle: `Sahnede: ${name} · ${k.current.song}`, badge: 'canlı', highlight: true }
  }
  if (k.queue.length) return { subtitle: `Sırada ${k.queue.length} kişi var`, badge: k.queue.length }
  return { subtitle: 'Sıraya gir, salon puanlasın' }
}
