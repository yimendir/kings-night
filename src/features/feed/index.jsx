// Canlı akış: every photo and short post of the night in one live stream, with reactions and comments.
// Additive by design: it only reads photos and writes its own event kinds (post, react, comment,
// feed_hide), so nothing else in the app depends on it.
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, serverNow, useParty } from '../../lib/store.js'
import { photoUrl } from '../../lib/supabase.js'
import { navigate, useRoute } from '../../lib/router.js'
import { Avatar, Button, Empty, Screen, haptic, toast } from '../../ui/index.jsx'
import './feed.css'

export const EMOJIS = ['❤️', '😂', '🔥', '🥂', '🎅']
const TEXT_MAX = 200
const MAX_ITEMS = 80

export function ago(iso) {
  const s = Math.max(0, (serverNow() - new Date(iso).getTime()) / 1000)
  if (s < 45) return 'az önce'
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} dk önce`
  if (s < 86400) return `${Math.round(s / 3600)} sa önce`
  return `${Math.round(s / 86400)} gün önce`
}

/** Everything the feed shows, derived from photos + events. Pure. */
export function buildFeed({ photos, events }) {
  const hidden = new Set()
  const posts = []
  const comments = new Map() // target -> [{ id, key, player_id, text, at }]
  const reactState = new Map() // `${target}|${emoji}|${player}` -> on
  for (const e of events) {
    if (e.kind === 'feed_hide' && e.ref) hidden.add(e.ref)
    else if (e.kind === 'post' && typeof e.data?.text === 'string') {
      posts.push({ key: `post:${e.id}`, type: 'post', at: e.created_at, player_id: e.player_id, text: e.data.text })
    } else if (e.kind === 'comment' && e.ref && typeof e.data?.text === 'string') {
      if (!comments.has(e.ref)) comments.set(e.ref, [])
      comments.get(e.ref).push({ key: `c:${e.id}`, player_id: e.player_id, text: e.data.text, at: e.created_at })
    } else if (e.kind === 'react' && e.ref && e.data?.emoji) {
      reactState.set(`${e.ref}|${e.data.emoji}|${e.player_id}`, e.data.on !== false)
    }
  }
  const reactions = new Map() // target -> { emoji: [playerIds] }
  for (const [k, on] of reactState) {
    if (!on) continue
    const [target, emoji, player] = k.split('|')
    if (!reactions.has(target)) reactions.set(target, {})
    const bag = reactions.get(target)
    ;(bag[emoji] ||= []).push(player)
  }
  for (const [target, list] of comments) {
    comments.set(
      target,
      list.filter((c) => !hidden.has(c.key)),
    )
  }
  const items = [
    ...photos.map((p) => ({ key: `photo:${p.id}`, type: 'photo', at: p.created_at, player_id: p.player_id, photo: p })),
    ...posts.filter((p) => !hidden.has(p.key)),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
  return { items, reactions, comments }
}

function seenKey(code) {
  return `kn:feed-seen:${code}`
}
function readSeen(code) {
  try {
    return window.localStorage.getItem(seenKey(code)) || ''
  } catch {
    return ''
  }
}
function writeSeen(code, iso) {
  try {
    window.localStorage.setItem(seenKey(code), iso)
  } catch {
    /* private mode */
  }
}

export function Reactions({ target, bag, meId }) {
  const [busy, setBusy] = useState(false)
  async function toggle(emoji) {
    if (busy) return
    const mine = bag?.[emoji]?.includes(meId)
    setBusy(true)
    haptic(8)
    try {
      await api.addEvent({ kind: 'react', ref: target, data: { emoji, on: !mine } })
    } catch {
      toast('Gönderemedik, tekrar dene', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="fd-reacts">
      {EMOJIS.map((emoji) => {
        const who = bag?.[emoji] || []
        return (
          <button
            key={emoji}
            type="button"
            className="fd-react"
            aria-pressed={who.includes(meId)}
            onClick={() => toggle(emoji)}
          >
            <span>{emoji}</span>
            {who.length > 0 && <span className="fd-react__n">{who.length}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** "❤️ Deniz, Ali · 🔥 Berra": everyone can see who reacted with what. */
export function ReactWho({ bag, playersById }) {
  const groups = EMOJIS.filter((e) => bag?.[e]?.length)
  if (!groups.length) return null
  return (
    <div className="fd-who">
      {groups.map((emoji) => (
        <span className="fd-who__group" key={emoji}>
          <span>{emoji}</span>
          {bag[emoji].map((id) => playersById[id]?.name || 'Biri').join(', ')}
        </span>
      ))}
    </div>
  )
}

function Comments({ target, list, playersById, meId, isHost }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const shown = open ? list : list.slice(-2)

  async function send(e) {
    e.preventDefault()
    const clean = text.trim().slice(0, TEXT_MAX)
    if (!clean || busy) return
    setBusy(true)
    try {
      await api.addEvent({ kind: 'comment', ref: target, data: { text: clean } })
      setText('')
      setOpen(true)
    } catch {
      toast('Yorum gitmedi, tekrar dene', { tone: 'error' })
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
    <div className="fd-comments">
      {list.length > shown.length && (
        <button type="button" className="fd-more" onClick={() => setOpen(true)}>
          {list.length} yorumun hepsini gör
        </button>
      )}
      {shown.map((c) => (
        <div className="fd-comment" key={c.key}>
          <span className="fd-comment__who">{playersById[c.player_id]?.name || 'Biri'}</span>
          <span className="fd-comment__text">{c.text}</span>
          {(c.player_id === meId || isHost) && (
            <button type="button" className="fd-comment__del" aria-label="Yorumu sil" onClick={() => hide(c.key)}>
              ×
            </button>
          )}
        </div>
      ))}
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
    </div>
  )
}

function Item({ item, feed, party }) {
  const { playersById, me, isHost } = party
  const author = playersById[item.player_id]
  const bag = feed.reactions.get(item.key)
  const list = feed.comments.get(item.key) || []
  const lastTap = useRef(0)

  function onPhotoTap() {
    const now = Date.now()
    if (now - lastTap.current < 320 && !bag?.['❤️']?.includes(me.id)) {
      haptic(12)
      api.addEvent({ kind: 'react', ref: item.key, data: { emoji: '❤️', on: true } }).catch(() => {})
    }
    lastTap.current = now
  }

  async function hidePost() {
    try {
      await api.addEvent({ kind: 'feed_hide', ref: item.key })
    } catch {
      toast('Silemedik, tekrar dene', { tone: 'error' })
    }
  }

  return (
    <article className="fd-item">
      <header className="fd-item__head">
        <Avatar player={author} size={36} />
        <div className="grow">
          <div className="fd-item__name">{author?.name || 'Biri'}</div>
          <div className="fd-item__time">{ago(item.at)}</div>
        </div>
        {item.type === 'post' && (item.player_id === me.id || isHost) && (
          <button type="button" className="fd-item__del" onClick={hidePost}>
            Sil
          </button>
        )}
      </header>

      {item.type === 'photo' ? (
        <>
          <button type="button" className="fd-photo" onClick={onPhotoTap} aria-label="Fotoğraf, beğenmek için iki kez dokun">
            <img
              src={photoUrl(item.photo.path)}
              alt=""
              loading="lazy"
              decoding="async"
              style={{ aspectRatio: item.photo.w && item.photo.h ? `${item.photo.w} / ${item.photo.h}` : '4 / 5' }}
            />
          </button>
          {item.photo.caption && <p className="fd-caption">{item.photo.caption}</p>}
        </>
      ) : (
        <p className="fd-post">{item.text}</p>
      )}

      <Reactions target={item.key} bag={bag} meId={me.id} />
      <ReactWho bag={bag} playersById={playersById} />
      <Comments target={item.key} list={list} playersById={playersById} meId={me.id} isHost={isHost} />
    </article>
  )
}

function Composer() {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  async function send(e) {
    e.preventDefault()
    const clean = text.trim().slice(0, TEXT_MAX)
    if (!clean || busy) return
    setBusy(true)
    try {
      await api.addEvent({ kind: 'post', data: { text: clean } })
      setText('')
      haptic(10)
    } catch {
      toast('Gönderemedik, yazdığın duruyor', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="fd-composer" onSubmit={send}>
      <input
        className="fd-composer__input"
        value={text}
        maxLength={TEXT_MAX}
        placeholder="Herkese bir şey yaz"
        enterKeyHint="send"
        onChange={(e) => setText(e.target.value)}
      />
      <button className="fd-composer__send" type="submit" disabled={!text.trim() || busy} aria-label="Gönder">
        ↑
      </button>
      <button type="button" className="fd-composer__cam" onClick={() => navigate('photos')} aria-label="Fotoğraf çek">
        📸
      </button>
    </form>
  )
}

export default function FeedScreen() {
  const party = useParty()
  const { photos, events, code, me } = party
  const feed = useMemo(() => buildFeed({ photos, events }), [photos, events])
  const newest = feed.items[0]?.at

  useEffect(() => {
    if (newest && code) writeSeen(code, newest)
  }, [newest, code])

  if (!me) return null
  const items = feed.items.slice(0, MAX_ITEMS)

  return (
    <Screen title="Canlı akış" subtitle="Çekilen, yazılan her şey anında burada">
      <Composer />
      {items.length === 0 ? (
        <Empty icon="⚡" title="Akış henüz boş">
          İlk fotoğrafı çek ya da bir şey yaz, herkesin telefonuna düşsün.
          <div style={{ marginTop: 16 }}>
            <Button variant="secondary" onClick={() => navigate('photos')}>
              Fotoğraf çek
            </Button>
          </div>
        </Empty>
      ) : (
        items.map((item) => <Item key={item.key} item={item} feed={feed} party={party} />)
      )}
    </Screen>
  )
}

/** A small pill at the bottom of any other screen when someone posts while the app is open. */
export function Overlay() {
  const party = useParty()
  const { route } = useRoute()
  const { photos, events, me, playersById } = party
  const known = useRef(null)
  const [pill, setPill] = useState(null)

  useEffect(() => {
    if (!me) return
    const current = [
      ...photos.map((p) => ({ key: `photo:${p.id}`, at: p.created_at, player_id: p.player_id, type: 'photo' })),
      ...events
        .filter((e) => e.kind === 'post')
        .map((e) => ({ key: `post:${e.id}`, at: e.created_at, player_id: e.player_id, type: 'post' })),
    ]
    if (known.current === null) {
      known.current = new Set(current.map((x) => x.key))
      return
    }
    const fresh = current.filter(
      (x) =>
        !known.current.has(x.key) && x.player_id !== me.id && serverNow() - new Date(x.at).getTime() < 30000,
    )
    current.forEach((x) => known.current.add(x.key))
    if (fresh.length) {
      const last = fresh[fresh.length - 1]
      setPill({ key: last.key, type: last.type, name: playersById[last.player_id]?.name || 'Biri' })
    }
  }, [photos, events, me, playersById])

  useEffect(() => {
    if (!pill) return undefined
    const t = window.setTimeout(() => setPill(null), 5500)
    return () => window.clearTimeout(t)
  }, [pill])

  if (!pill || route === 'feed') return null
  return (
    <button
      type="button"
      className="fd-pill"
      onClick={() => {
        setPill(null)
        navigate('feed')
      }}
    >
      <span>{pill.type === 'photo' ? '📸' : '💬'}</span>
      <span className="fd-pill__text">
        {pill.name} {pill.type === 'photo' ? 'fotoğraf ekledi' : 'bir şey yazdı'}
      </span>
      <span className="fd-pill__go">Gör</span>
    </button>
  )
}

export function tile(party) {
  const { photos, events, me, code, playersById } = party
  if (!me) return {}
  const seen = readSeen(code)
  let unseen = 0
  let last = null
  for (const p of photos) {
    if (!last || p.created_at > last.at) last = { at: p.created_at, player_id: p.player_id, type: 'photo' }
    if (p.player_id !== me.id && p.created_at > seen) unseen += 1
  }
  for (const e of events) {
    if (e.kind !== 'post') continue
    if (!last || e.created_at > last.at) last = { at: e.created_at, player_id: e.player_id, type: 'post' }
    if (e.player_id !== me.id && e.created_at > seen) unseen += 1
  }
  if (!last) return { subtitle: 'Fotoğraflar ve yazılanlar, anında' }
  const name = playersById[last.player_id]?.name || 'Biri'
  return {
    subtitle: `${name} ${last.type === 'photo' ? 'fotoğraf ekledi' : 'bir şey yazdı'} · ${ago(last.at)}`,
    badge: unseen > 0 ? `${unseen} yeni` : null,
    highlight: unseen > 0,
  }
}
