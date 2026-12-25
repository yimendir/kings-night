import { useCallback, useEffect, useRef, useState } from 'react'
import { serverNow } from '../../lib/store.js'
import { toast } from '../../ui/index.jsx'

/** Server-clock "now" that ticks every `ms` while `active`. Only read it while active. */
export function useNow(active, ms = 1000) {
  const [now, setNow] = useState(() => serverNow())
  useEffect(() => {
    if (!active) return undefined
    const tick = () => setNow(serverNow())
    // until the first tick `now` may be old, which only ever means "nothing has timed out yet"
    const first = window.setTimeout(tick, 0)
    const timer = window.setInterval(tick, ms)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [active, ms])
  return now
}

/**
 * const [busy, run] = useBusy()
 * run(() => drawCard()) ignores taps while one is in flight and toasts a thrown error.
 * Resolves the action's result, or undefined when it threw or was ignored.
 */
export function useBusy() {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const run = useCallback(async (fn) => {
    if (lock.current) return undefined
    lock.current = true
    setBusy(true)
    try {
      return await fn()
    } catch (err) {
      toast(err?.message || 'Olmadı, tekrar dene', { tone: 'error' })
      return undefined
    } finally {
      lock.current = false
      setBusy(false)
    }
  }, [])
  return [busy, run]
}
