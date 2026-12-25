// Canlı akış: every photo, short post, dare and Noel Baba line of the night in one live stream, with
// reactions and comments. Additive by design: it only reads photos and writes its own event kinds
// (post, react, comment, feed_hide, dare, dare_done, dare_pass, group, group_done, group_end, santa),
// so nothing else in the app depends on it.
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, serverNow, useParty } from '../../lib/store.js'
import { photoUrl } from '../../lib/supabase.js'
import { navigate, useRoute } from '../../lib/router.js'
import { Avatar, Button, Chip, Empty, PlayerPicker, Screen, Sheet, celebrate, haptic, toast } from '../../ui/index.jsx'
import { DARES, DARE_COOLDOWN_MS, DARE_OPEN_MAX, DARE_TTL_MS, GROUP_PRESETS, santaLines } from './play.js'
import { savePhoto } from './save.js'
import './feed.css'

export const EMOJIS = ['❤️', '😂', '🔥', '🥂', '🎅']
const TEXT_MAX = 200
const MAX_ITEMS = 80
const SANTA = { name: 'Noel Baba', emoji: '🎅', team: 'chicks' }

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
  const rows = []
  const comments = new Map() // target -> [{ key, player_id, text, at }]
  const reactState = new Map() // `${target}|${emoji}|${player}` -> on
  const dareState = new Map() // dare key -> 'done' | 'pass'
  const groupDone = new Map() // group key -> Set(playerId)
  const groupEnded = new Set()
  let group = null
  for (const e of events) {
    const d = e.data || {}
    switch (e.kind) {
      case 'feed_hide':
        if (e.ref) hidden.add(e.ref)
        break
      case 'post':
        if (typeof d.text === 'string') {
          rows.push({ key: `post:${e.id}`, type: 'post', at: e.created_at, player_id: e.player_id, text: d.text })
        }
        break
      case 'santa':
        if (typeof d.text === 'string') rows.push({ key: `santa:${e.id}`, type: 'santa', at: e.created_at, text: d.text })
        break
      case 'dare':
        if (d.to && typeof d.text === 'string') {
          rows.push({
            key: `dare:${e.id}`,
            type: 'dare',
            at: e.created_at,
            player_id: e.player_id,
            to: d.to,
            text: d.text,
            emoji: d.emoji || '🎁',
          })
        }
        break
      case 'dare_done':
        if (e.ref) dareState.set(e.ref, 'done')
        break
      case 'dare_pass':
        if (e.ref && !dareState.has(e.ref)) dareState.set(e.ref, 'pass')
        break
      case 'group':
        if (typeof d.text === 'string') group = { key: `group:${e.id}`, at: e.created_at, by: e.player_id, text: d.text }
        break
      case 'group_done':
        if (e.ref && e.player_id) {
          if (!groupDone.has(e.ref)) groupDone.set(e.ref, new Set())
          groupDone.get(e.ref).add(e.player_id)
        }
        break
      case 'group_end':
        if (e.ref) groupEnded.add(e.ref)
        break
      case 'comment':
        if (e.ref && typeof d.text === 'string') {
          if (!comments.has(e.ref)) comments.set(e.ref, [])
          comments.get(e.ref).push({ key: `c:${e.id}`, player_id: e.player_id, text: d.text, at: e.created_at })
        }
        break
      case 'react':
        if (e.ref && d.emoji) reactState.set(`${e.ref}|${d.emoji}|${e.player_id}`, d.on !== false)
        break
      default:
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
  for (const r of rows) {
    if (r.type === 'dare') r.status = dareState.get(r.key) || 'open'
  }
  const items = [
    ...photos.map((p) => ({ key: `photo:${p.id}`, type: 'photo', at: p.created_at, player_id: p.player_id, photo: p })),
    ...rows.filter((r) => !hidden.has(r.key)),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
  const activeGroup =
    group && !groupEnded.has(group.key) && !hidden.has(group.key)
      ? { ...group, done: [...(groupDone.get(group.key) || [])] }
      : null
  return { items, reactions, comments, group: activeGroup }
}

/** Dares still waiting for this player's answer. */
function openDaresFor(items, playerId, now) {
  return items.filter(
    (i) => i.type === 'dare' && i.to === playerId && i.status === 'open' && now - new Date(i.at).getTime() < DARE_TTL_MS,
  )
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

function DareBody({ item, party }) {
  const { playersById, me } = party
  const [busy, setBusy] = useState(false)
  const target = playersById[item.to]
  const mine = item.to === me.id
  const lapsed = item.status === 'open' && serverNow() - new Date(item.at).getTime() > DARE_TTL_MS

  async function answer(kind) {
    if (busy) return
    setBusy(true)
    try {
      await api.addEvent({ kind, ref: item.key, onceKey: `${kind}:${item.key}` })
      if (kind === 'dare_done') {
        haptic([10, 40, 20])
        celebrate({ count: 50 })
      }
    } catch {
      toast('Gönderemedik, tekrar dene', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`fd-dare fd-dare--${item.status}`}>
      <div className="fd-dare__to">
        <span className="fd-dare__emoji">{item.emoji}</span>
        <span>
          <b>{target?.name || 'Biri'}</b> için görev
        </span>
        {item.status === 'done' && <Chip tone="pine">Yaptı</Chip>}
        {item.status === 'pass' && <Chip>Pas geçti</Chip>}
        {item.status === 'open' && !lapsed && <Chip tone="gold">Bekliyor</Chip>}
        {lapsed && <Chip>Süresi doldu</Chip>}
      </div>
      <p className="fd-dare__text">{item.text}</p>
      {mine && item.status === 'open' && !lapsed && (
        <div className="fd-dare__actions">
          <Button size="sm" variant="pine" loading={busy} onClick={() => answer('dare_done')}>
            Yaptım
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => answer('dare_pass')}>
            Pas
          </Button>
        </div>
      )}
    </div>
  )
}

function Item({ item, feed, party }) {
  const { playersById, me, isHost } = party
  const author = item.type === 'santa' ? SANTA : playersById[item.player_id]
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

  async function hideItem() {
    try {
      await api.addEvent({ kind: 'feed_hide', ref: item.key })
    } catch {
      toast('Silemedik, tekrar dene', { tone: 'error' })
    }
  }

  const canHide =
    (item.type === 'post' && (item.player_id === me.id || isHost)) ||
    ((item.type === 'dare' || item.type === 'santa') && isHost)

  return (
    <article className={`fd-item fd-item--${item.type}`}>
      <header className="fd-item__head">
        <Avatar player={author} size={36} />
        <div className="grow">
          <div className="fd-item__name">{author?.name || 'Biri'}</div>
          <div className="fd-item__time">{ago(item.at)}</div>
        </div>
        {canHide && (
          <button type="button" className="fd-item__del" onClick={hideItem}>
            Sil
          </button>
        )}
      </header>

      {item.type === 'photo' && (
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
          <button type="button" className="fd-save" onClick={() => savePhoto(item.photo)}>
            ⬇ Telefonuma indir
          </button>
        </>
      )}
      {(item.type === 'post' || item.type === 'santa') && <p className="fd-post">{item.text}</p>}
      {item.type === 'dare' && <DareBody item={item} party={party} />}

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

/** Pick a person, pick one of the ready-made dares, send. */
function DareSheet({ open, onClose, party, feed }) {
  const { players, me, events } = party
  const [to, setTo] = useState(null)
  const [dareId, setDareId] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) {
      setTo(null)
      setDareId(null)
    }
  }, [open])

  async function send() {
    const dare = DARES.find((d) => d.id === dareId)
    if (!to || !dare || busy) return
    const now = serverNow()
    const lastMine = [...events].reverse().find((e) => e.kind === 'dare' && e.player_id === me.id)
    if (lastMine && now - new Date(lastMine.created_at).getTime() < DARE_COOLDOWN_MS) {
      toast('Az önce görev verdin. Bir iki dakika sonra tekrar dene.')
      return
    }
    if (openDaresFor(feed.items, to, now).length >= DARE_OPEN_MAX) {
      toast('Onun bekleyen görevi var. Önce onları bitirsin.')
      return
    }
    setBusy(true)
    try {
      const others = players.filter((p) => p.id !== me.id && p.id !== to)
      const other = others.length ? others[Math.floor(Math.random() * others.length)].name : 'yanındaki biri'
      const text = dare.text.replace('{other}', other)
      await api.addEvent({ kind: 'dare', data: { to, dare: dare.id, text, emoji: dare.emoji } })
      haptic(12)
      toast('Görev gitti', { tone: 'success' })
      onClose()
    } catch {
      toast('Gönderemedik, tekrar dene', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={to ? 'Hangi görev?' : 'Kime görev veriyorsun?'}>
      {!to ? (
        <div className="stack" style={{ '--gap': '14px' }}>
          <p className="t-small t-muted">Görevi herkes akışta görür. İsteyen pas geçebilir.</p>
          <PlayerPicker players={players} value={to} onChange={setTo} exclude={[me.id]} />
        </div>
      ) : (
        <div className="stack" style={{ '--gap': '12px' }}>
          <div className="fd-dares">
            <div className="t-label">Birlikte</div>
            {DARES.filter((d) => d.collab).map((d) => (
              <button
                key={d.id}
                type="button"
                className="fd-dareopt"
                aria-pressed={dareId === d.id}
                onClick={() => setDareId(d.id)}
              >
                <span className="fd-dareopt__emoji">{d.emoji}</span>
                <span>{d.text.replace('{other}', 'Rastgele biri')}</span>
              </button>
            ))}
            <div className="t-label" style={{ marginTop: 6 }}>
              Tek başına
            </div>
            {DARES.filter((d) => !d.collab).map((d) => (
              <button
                key={d.id}
                type="button"
                className="fd-dareopt"
                aria-pressed={dareId === d.id}
                onClick={() => setDareId(d.id)}
              >
                <span className="fd-dareopt__emoji">{d.emoji}</span>
                <span>{d.text}</span>
              </button>
            ))}
          </div>
          <div className="fd-sheetfoot">
            <Button variant="secondary" onClick={() => setTo(null)}>
              Geri
            </Button>
            <Button className="grow" disabled={!dareId} loading={busy} onClick={send}>
              Görevi gönder
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  )
}

/** Host only: start a task for the whole room. */
function GroupSheet({ open, onClose }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  async function start(value) {
    const clean = value.trim().slice(0, 140)
    if (!clean || busy) return
    setBusy(true)
    try {
      await api.addEvent({ kind: 'group', data: { text: clean } })
      toast('Ortak görev herkese gitti', { tone: 'success' })
      setText('')
      onClose()
    } catch {
      toast('Başlatamadık, tekrar dene', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Ortak görev başlat">
      <div className="stack" style={{ '--gap': '12px' }}>
        <p className="t-small t-muted">Herkesin telefonuna düşer. Yenisini başlatınca eskisi kapanır.</p>
        <div className="fd-dares">
          {GROUP_PRESETS.map((p) => (
            <button key={p} type="button" className="fd-dareopt" disabled={busy} onClick={() => start(p)}>
              <span>{p}</span>
            </button>
          ))}
        </div>
        <form
          className="fd-commentbox"
          onSubmit={(e) => {
            e.preventDefault()
            start(text)
          }}
        >
          <input
            className="fd-commentbox__input"
            value={text}
            maxLength={140}
            placeholder="Ya da kendin yaz"
            enterKeyHint="send"
            onChange={(e) => setText(e.target.value)}
          />
          <button className="fd-commentbox__send" type="submit" disabled={!text.trim() || busy} aria-label="Başlat">
            ↑
          </button>
        </form>
      </div>
    </Sheet>
  )
}

function GroupCard({ group, party }) {
  const { players, playersById, me, isHost } = party
  const [busy, setBusy] = useState(false)
  const done = group.done.includes(me.id)
  const total = Math.max(players.length, group.done.length)
  const pct = total ? Math.round((group.done.length / total) * 100) : 0

  async function act(kind, onceKey) {
    if (busy) return
    setBusy(true)
    try {
      await api.addEvent({ kind, ref: group.key, onceKey })
      if (kind === 'group_done') {
        haptic([10, 40, 20])
        celebrate({ count: 40 })
      }
    } catch {
      toast('Gönderemedik, tekrar dene', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="fd-group">
      <div className="fd-group__label">Ortak görev</div>
      <p className="fd-group__text">{group.text}</p>
      <div className="fd-group__bar">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="fd-group__meta">
        <span>
          {group.done.length} / {total} kişi yaptı
        </span>
        <span className="fd-group__faces">
          {group.done.slice(-6).map((id) => (
            <Avatar key={id} player={playersById[id]} size={24} />
          ))}
        </span>
      </div>
      <div className="fd-dare__actions">
        {done ? (
          <Chip tone="pine">Sen yaptın</Chip>
        ) : (
          <Button size="sm" variant="gold" loading={busy} onClick={() => act('group_done', `gd:${group.key}:${me.id}`)}>
            Yaptım
          </Button>
        )}
        {isHost && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => act('group_end', `ge:${group.key}`)}>
            Görevi bitir
          </Button>
        )}
      </div>
    </section>
  )
}

export default function FeedScreen() {
  const party = useParty()
  const { photos, events, code, me, isHost } = party
  const feed = useMemo(() => buildFeed({ photos, events }), [photos, events])
  const newest = feed.items[0]?.at
  const [dareOpen, setDareOpen] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)

  useEffect(() => {
    if (newest && code) writeSeen(code, newest)
  }, [newest, code])

  if (!me) return null
  const items = feed.items.slice(0, MAX_ITEMS)

  return (
    <Screen title="Canlı akış" subtitle="Çekilen, yazılan her şey anında burada">
      <Composer />
      <div className="fd-actions">
        <button type="button" className="fd-action" onClick={() => setDareOpen(true)}>
          🎁 Birine görev ver
        </button>
        {isHost && (
          <button type="button" className="fd-action fd-action--host" onClick={() => setGroupOpen(true)}>
            🍪 Ortak görev
          </button>
        )}
      </div>

      {feed.group && <GroupCard group={feed.group} party={party} />}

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

      <DareSheet open={dareOpen} onClose={() => setDareOpen(false)} party={party} feed={feed} />
      <GroupSheet open={groupOpen} onClose={() => setGroupOpen(false)} />
    </Screen>
  )
}

function pillFor(item, playersById, meId) {
  const name = playersById[item.player_id]?.name || 'Biri'
  if (item.type === 'photo') return { icon: '📸', text: `${name} fotoğraf ekledi` }
  if (item.type === 'post') return { icon: '💬', text: `${name} bir şey yazdı` }
  if (item.type === 'santa') return { icon: '🎅', text: item.text }
  if (item.type === 'group') return { icon: '🍪', text: `Ortak görev: ${item.text}`, strong: true }
  if (item.type === 'dare') {
    return item.to === meId
      ? { icon: '🎁', text: `${name} sana görev verdi`, strong: true }
      : { icon: '🎁', text: `${name}, ${playersById[item.to]?.name || 'birine'} görev verdi` }
  }
  return null
}

/**
 * Mounted on every screen. Shows a small pill when something lands in the feed while the app is
 * open, and lets Noel Baba speak: every phone works out his next line, the once-key keeps one copy.
 */
export function Overlay() {
  const party = useParty()
  const { route } = useRoute()
  const { photos, events, quotes, players, me, playersById } = party
  const known = useRef(null)
  const posting = useRef(false)
  const [pill, setPill] = useState(null)
  const feed = useMemo(() => buildFeed({ photos, events }), [photos, events])

  useEffect(() => {
    if (!me) return
    const current = feed.group ? [...feed.items, { ...feed.group, type: 'group', player_id: feed.group.by }] : feed.items
    if (known.current === null) {
      known.current = new Set(current.map((x) => x.key))
      return
    }
    const now = serverNow()
    const fresh = current.filter(
      (x) => !known.current.has(x.key) && x.player_id !== me.id && now - new Date(x.at).getTime() < 30000,
    )
    current.forEach((x) => known.current.add(x.key))
    if (!fresh.length) return
    const pick = fresh.find((x) => x.type === 'dare' && x.to === me.id) || fresh.find((x) => x.type === 'group') || fresh[0]
    const next = pillFor(pick, playersById, me.id)
    if (next) {
      if (next.strong) haptic([20, 60, 20])
      setPill({ key: pick.key, ...next })
    }
  }, [feed, me, playersById])

  useEffect(() => {
    if (!pill) return undefined
    const t = window.setTimeout(() => setPill(null), pill.strong ? 9000 : 5500)
    return () => window.clearTimeout(t)
  }, [pill])

  // Noel Baba. One line at a time, so a phone that opens late does not dump a pile of them.
  useEffect(() => {
    if (!me || posting.current) return undefined
    const t = window.setTimeout(async () => {
      if (posting.current) return
      const said = new Set(events.filter((e) => e.kind === 'santa').map((e) => e.once_key))
      const line = santaLines({ players, playersById, events, photos, quotes, now: serverNow() }).find(
        (l) => !said.has(l.key),
      )
      if (!line) return
      posting.current = true
      try {
        await api.addEvent({ kind: 'santa', playerId: null, data: { text: line.text }, onceKey: line.key })
      } catch {
        /* another phone will say it */
      } finally {
        window.setTimeout(() => {
          posting.current = false
        }, 4000)
      }
    }, 1500 + Math.random() * 2500)
    return () => window.clearTimeout(t)
  }, [me, events, photos, quotes, players, playersById])

  if (!pill || route === 'feed') return null
  return (
    <button
      type="button"
      className={`fd-pill${pill.strong ? ' fd-pill--strong' : ''}`}
      onClick={() => {
        setPill(null)
        navigate('feed')
      }}
    >
      <span>{pill.icon}</span>
      <span className="fd-pill__text">{pill.text}</span>
      <span className="fd-pill__go">Gör</span>
    </button>
  )
}

export function tile(party) {
  const { photos, events, me, code, playersById } = party
  if (!me) return {}
  const feed = buildFeed({ photos, events })
  const mine = openDaresFor(feed.items, me.id, serverNow())
  if (mine.length) {
    return {
      subtitle: `🎁 ${playersById[mine[0].player_id]?.name || 'Biri'} sana görev verdi`,
      badge: 'görev',
      highlight: true,
    }
  }
  if (feed.group && !feed.group.done.includes(me.id)) {
    return { subtitle: `Ortak görev: ${feed.group.text}`, badge: 'herkes', highlight: true }
  }
  const seen = readSeen(code)
  const last = feed.items[0]
  if (!last) return { subtitle: 'Fotoğraflar ve yazılanlar, anında' }
  const unseen = feed.items.filter((i) => i.player_id !== me.id && i.at > seen).length
  const what = pillFor(last, playersById, me.id)
  return {
    subtitle: `${what?.text || 'Yeni bir şey var'} · ${ago(last.at)}`,
    badge: unseen > 0 ? `${unseen} yeni` : null,
    highlight: unseen > 0,
  }
}
