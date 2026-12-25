import { useCallback, useEffect, useRef, useState } from 'react'
import { toast, haptic } from '../../ui/index.jsx'

const TIMEOUT_MS = 20000

/**
 * One request at a time for the whole panel.
 *   const { busy, run } = useActions()
 *   run('reset', () => resetGame(), { success: 'Deste karıldı' })
 * `busy` is the key of the running action (or null): the button with that key shows its spinner and
 * every other action button is disabled, so a double tap or two hosts' thumbs cannot fire twice.
 * The lock lives in a ref, so a second tap in the same frame is dropped too.
 * Resolves true on success, false on failure (the toast is already shown either way).
 */
export function useActions() {
  const [busy, setBusy] = useState(null)
  const lock = useRef(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const run = useCallback(async (key, fn, { success } = {}) => {
    if (lock.current) return false
    lock.current = key
    setBusy(key)
    let timer
    try {
      const res = await Promise.race([
        fn(),
        // a phone that lost wifi must not leave the panel locked for the rest of the night
        new Promise((_, reject) => {
          timer = window.setTimeout(
            () => reject(new Error('Bağlantı yavaş. Bir bak, olmadıysa tekrar dene.')),
            TIMEOUT_MS,
          )
        }),
      ])
      const message = typeof success === 'function' ? success(res) : success
      if (message) toast(message, { tone: 'success' })
      haptic()
      return true
    } catch (err) {
      toast(err?.message || 'Olmadı, tekrar dene', { tone: 'error' })
      return false
    } finally {
      window.clearTimeout(timer)
      lock.current = null
      if (alive.current) setBusy(null)
    }
  }, [])

  return { busy, run }
}

/**
 * Height of the on-screen keyboard in px (0 when closed). Bottom sheets are fixed to the layout
 * viewport, which phones do not shrink for the keyboard, so a sheet with a text field pads itself
 * by this much to keep the field and its button visible.
 */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return undefined
    const update = () => {
      const gap = Math.round(document.documentElement.clientHeight - vv.height - vv.offsetTop)
      setInset(gap > 120 ? gap : 0) // anything smaller is a browser toolbar, not a keyboard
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

/** Copies text to the clipboard, with the old-school fallback for in-app browsers. */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* fall through to the textarea trick */
  }
  try {
    const el = document.createElement('textarea')
    el.value = text
    el.setAttribute('readonly', '')
    Object.assign(el.style, { position: 'fixed', top: '0', left: '0', opacity: '0' })
    document.body.appendChild(el)
    el.select()
    el.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    el.remove()
    return ok
  } catch {
    return false
  }
}
