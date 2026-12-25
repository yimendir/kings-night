import { useEffect, useState } from 'react'
import { serverNow } from '../../lib/store.js'
import { tend } from './logic.js'

/** Run the mission housekeeping whenever something it looks at changed. */
export function useTend(party) {
  const { ready, me, missions, events, photos, quotes, players } = party
  const meId = me?.id
  const guests = players.length
  useEffect(() => {
    if (ready && meId) tend()
  }, [ready, meId, missions, events, photos, quotes, guests])
}

/** Milliseconds left until `until` on the server clock, ticking while it is in the future. */
export function useCountdown(until) {
  const [left, setLeft] = useState(() => Math.max(0, until - serverNow()))
  useEffect(() => {
    let timer = null
    const update = () => {
      const ms = Math.max(0, until - serverNow())
      setLeft(ms)
      if (!ms && timer) window.clearInterval(timer)
    }
    update()
    if (until > serverNow()) timer = window.setInterval(update, 500)
    return () => window.clearInterval(timer)
  }, [until])
  return left
}

/** Height of the on-screen keyboard, so a bottom sheet can lift its content above it. */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return undefined
    const update = () => {
      const hidden = Math.round(window.innerHeight - vv.height - vv.offsetTop)
      setInset(hidden > 80 ? hidden : 0)
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
  return inset
}

export function clockText(ms) {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
