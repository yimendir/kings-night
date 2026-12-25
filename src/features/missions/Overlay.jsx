import { useEffect, useRef, useState } from 'react'
import { useParty } from '../../lib/store.js'
import { navigate, useRoute } from '../../lib/router.js'
import { celebrate, haptic } from '../../ui/index.jsx'
import { findPairMission } from './pure.js'
import { foundOnThisPhone } from './logic.js'
import { useTend } from './hooks.js'

/**
 * Mounted on every screen. Deals and tends my solo missions, and tells me about the two things
 * that can happen to me while I am somewhere else in the app: a new pair round, and my partner
 * finding me. Whatever already existed when the app was opened is never announced.
 */
export function Overlay() {
  const party = useParty()
  const { route } = useRoute()
  const [banner, setBanner] = useState(null)
  const seen = useRef(null)

  const { ready, me, events, missions, playersById } = party
  const meId = me?.id
  const round = Number(party.docs?.pairs?.data?.round) || 0

  useTend(party)

  useEffect(() => {
    if (!ready || !meId) return
    const foundMe = events.filter((e) => e.kind === 'pair_found' && e.player_id === meId)
    if (!seen.current || seen.current.meId !== meId) {
      // first look: everything so far is old news
      seen.current = { meId, found: new Set(foundMe.map((e) => e.id)), round }
      return
    }
    const s = seen.current
    let next = null

    for (const e of foundMe) {
      if (s.found.has(e.id)) continue
      s.found.add(e.id)
      const r = Number(e.data?.round) || 0
      if (r !== round || foundOnThisPhone(r)) continue
      const partner = playersById[e.data?.partner]
      const points = Number(e.data?.points) || 0
      next = {
        kind: 'found',
        icon: '🎉',
        title: partner ? `${partner.name} seni buldu` : 'Eşin seni buldu',
        sub: points ? `Eşleştiniz · +${points} puan` : 'Eşleştiniz',
      }
    }

    if (round > s.round) {
      // wait for my word to arrive; a guest who joined mid-round never gets one and hears nothing
      const mine = findPairMission(missions, meId, round)
      if (mine) {
        s.round = round
        if (!next && mine.status === 'active') {
          if (route === 'missions') haptic(20)
          else next = { kind: 'round', icon: '🧭', title: 'Yeni eş turu · gizli kelimen hazır', sub: 'Bakmak için dokun' }
        }
      }
    }

    if (next) {
      setBanner({ ...next, id: Date.now() })
      if (next.kind === 'found') {
        celebrate()
        haptic([30, 50, 30])
      } else {
        haptic(20)
      }
    }
  }, [ready, meId, round, events, missions, playersById, route])

  useEffect(() => {
    if (!banner) return undefined
    const t = window.setTimeout(() => setBanner(null), banner.kind === 'found' ? 9000 : 12000)
    return () => window.clearTimeout(t)
  }, [banner])

  if (!banner || !meId) return null
  return (
    <div className="ms-banner-wrap">
      <div key={banner.id} className={`ms-banner ms-banner--${banner.kind}`} role="status">
        <button
          type="button"
          className="ms-banner__main"
          onClick={() => {
            setBanner(null)
            if (route !== 'missions') navigate('missions')
          }}
        >
          <span className="ms-banner__icon" aria-hidden="true">
            {banner.icon}
          </span>
          <span className="ms-banner__text">
            <span className="ms-banner__title">{banner.title}</span>
            <span className="ms-banner__sub">{banner.sub}</span>
          </span>
        </button>
        <button type="button" className="ms-banner__close" aria-label="Kapat" onClick={() => setBanner(null)}>
          ×
        </button>
      </div>
    </div>
  )
}
