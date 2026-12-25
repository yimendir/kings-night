// Live status for the Kings tile on the home screen. Called during render: pure and cheap.
import { gameOf } from './logic.js'

export function tile(party) {
  const g = gameOf(party)
  if (!g || g.status !== 'playing') return { subtitle: 'Henüz başlamadı' }
  const badge = g.drawCount > 0 ? g.drawCount : undefined
  const holder = party.playersById?.[g.turnPlayerId]
  if (party.me && holder && holder.id === party.me.id) return { subtitle: 'Sıra sende', badge, highlight: true }
  return { subtitle: holder ? `Sıra: ${holder.name}` : 'Oyun sürüyor', badge }
}
