import { serverNow } from '../../lib/store.js'
import { tileInfo } from './pure.js'

/** Home tile status: { subtitle, badge, highlight }. Called during render, so it only reads. */
export function tile(party) {
  if (!party?.ready || !party.me) return {}
  try {
    return tileInfo(party, serverNow())
  } catch {
    return {}
  }
}
