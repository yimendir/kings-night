// Low-latency link between the phones (controllers) and the TV (which runs the game).
// Fire-and-forget broadcast on its own channel: nothing here is stored.
import { supabase } from '../../lib/supabase.js'

export function joinArena(code, handlers = {}) {
  const ch = supabase.channel(`arena:${code}`, { config: { broadcast: { self: false, ack: false } } })
  for (const [event, fn] of Object.entries(handlers)) {
    ch.on('broadcast', { event }, ({ payload }) => fn(payload || {}))
  }
  ch.subscribe()
  return {
    send(event, payload) {
      try {
        Promise.resolve(ch.send({ type: 'broadcast', event, payload })).catch(() => {})
      } catch {
        /* socket not ready: the next message will go */
      }
    },
    close() {
      supabase.removeChannel(ch)
    },
  }
}
