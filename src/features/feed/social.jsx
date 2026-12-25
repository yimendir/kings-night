// Likes and comments for one photo, used inside the gallery's full-screen view.
// Same data as the live feed (events with ref `photo:<id>`), so both places always agree.
import { useEffect, useMemo, useState } from 'react'
import { api, useParty } from '../../lib/store.js'
import { Avatar, Sheet, haptic, toast } from '../../ui/index.jsx'
import { EMOJIS, Reactions, ago, buildFeed } from './index.jsx'
import { savePhoto } from './save.js'
import './feed.css'

const TEXT_MAX = 200

/** How much of the screen the on-screen keyboard covers, so the input can stay above it. */
function useKeyboardInset(active) {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) return undefined
    const update = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
      setInset(0)
    }
  }, [active])
  return inset
}

function names(ids, playersById, max = 2) {
  const list = ids.map((id) => playersById[id]?.name || 'Biri')
  if (list.length <= max) return list.join(', ')
  return `${list.slice(0, max).join(', ')} ve ${list.length - max} kişi`
}

export function PhotoSocial({ photoId }) {
  const { photos, events, me, playersById, isHost } = useParty()
  const feed = useMemo(() => buildFeed({ photos, events }), [photos, events])
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const inset = useKeyboardInset(open)

  if (!me) return null
  const target = `photo:${photoId}`
  const bag = feed.reactions.get(target) || {}
  const comments = feed.comments.get(target) || []
  const hearts = bag['❤️'] || []
  const liked = hearts.includes(me.id)
  const everyone = [...new Set(EMOJIS.flatMap((e) => bag[e] || []))]

  async function toggleLike() {
    haptic(10)
    try {
      await api.addEvent({ kind: 'react', ref: target, data: { emoji: '❤️', on: !liked } })
    } catch {
      toast('Gönderemedik, tekrar dene', { tone: 'error' })
    }
  }

  async function send(e) {
    e.preventDefault()
    const clean = text.trim().slice(0, TEXT_MAX)
    if (!clean || busy) return
    setBusy(true)
    try {
      await api.addEvent({ kind: 'comment', ref: target, data: { text: clean } })
      setText('')
    } catch {
      toast('Yorum gitmedi, yazdığın duruyor', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function hide(key) {
    try {
      await api.addEvent({ kind: 'feed_hide', ref: key })
    } catch {
      toast('Silemedik, tekrar dene', { tone: 'error' })
    }
  }

  return (
    <div className="fd-social">
      <div className="fd-social__row">
        <button type="button" className="fd-social__btn" aria-pressed={liked} onClick={toggleLike}>
          <span>{liked ? '❤️' : '🤍'}</span>
          <span className="fd-social__n">{hearts.length}</span>
        </button>
        <button type="button" className="fd-social__btn" onClick={() => setOpen(true)}>
          <span>💬</span>
          <span className="fd-social__n">{comments.length}</span>
        </button>
        <button
          type="button"
          className="fd-social__btn"
          aria-label="Fotoğrafı indir"
          onClick={() => {
            const photo = photos.find((p) => p.id === photoId)
            if (photo) savePhoto(photo)
          }}
        >
          <span>⬇</span>
          <span className="fd-social__n">İndir</span>
        </button>
        <button type="button" className="fd-social__summary" onClick={() => setOpen(true)}>
          {everyone.length ? `${names(everyone, playersById)} tepki verdi` : 'İlk beğenen sen ol'}
        </button>
      </div>
      {comments.length > 0 && (
        <button type="button" className="fd-social__last" onClick={() => setOpen(true)}>
          <b>{playersById[comments[comments.length - 1].player_id]?.name || 'Biri'}</b>{' '}
          {comments[comments.length - 1].text}
        </button>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title="Beğeniler ve yorumlar">
        <div className="fd-sheet" style={{ paddingBottom: inset }}>
          <Reactions target={target} bag={bag} meId={me.id} />

          {everyone.length > 0 && (
            <div className="fd-sheet__who">
              {EMOJIS.filter((e) => bag[e]?.length).map((emoji) => (
                <div className="fd-sheet__whorow" key={emoji}>
                  <span className="fd-sheet__emoji">{emoji}</span>
                  <span>{bag[emoji].map((id) => playersById[id]?.name || 'Biri').join(', ')}</span>
                </div>
              ))}
            </div>
          )}

          <form className="fd-commentbox" onSubmit={send}>
            <input
              className="fd-commentbox__input"
              value={text}
              maxLength={TEXT_MAX}
              placeholder="Yorum yaz"
              enterKeyHint="send"
              onChange={(e) => setText(e.target.value)}
            />
            <button className="fd-commentbox__send" type="submit" disabled={!text.trim() || busy} aria-label="Gönder">
              ↑
            </button>
          </form>

          {comments.length === 0 ? (
            <p className="t-small t-muted">Henüz yorum yok. İlkini sen yaz.</p>
          ) : (
            <div className="fd-sheet__comments">
              {[...comments].reverse().map((c) => (
                <div className="fd-sheet__comment" key={c.key}>
                  <Avatar player={playersById[c.player_id]} size={32} />
                  <div className="grow">
                    <div className="fd-sheet__meta">
                      <b>{playersById[c.player_id]?.name || 'Biri'}</b>
                      <span className="t-muted"> · {ago(c.at)}</span>
                    </div>
                    <div className="fd-sheet__text">{c.text}</div>
                  </div>
                  {(c.player_id === me.id || isHost) && (
                    <button type="button" className="fd-comment__del" aria-label="Yorumu sil" onClick={() => hide(c.key)}>
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Sheet>
    </div>
  )
}
