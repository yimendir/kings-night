// Host control panel: the two hosts run the night from this one page.
import { useEffect, useState } from 'react'
import { useParty } from '../../lib/store.js'
import { navigate } from '../../lib/router.js'
import { Button, Empty, Screen, Spinner } from '../../ui/index.jsx'
import { headline } from './stats.js'
import Panel from './Panel.jsx'
import './host.css'

/** Home tile: "12 kişi · 9 çevrimiçi" */
export function tile(party) {
  return { subtitle: headline(party?.players, party?.online) }
}

export default function HostScreen() {
  const party = useParty()

  // The host key is checked against the server right after the first load. Opening this page
  // directly would flash the "host only" message for that moment, so give the check a beat.
  const [grace, setGrace] = useState(true)
  useEffect(() => {
    const t = window.setTimeout(() => setGrace(false), 1500)
    return () => window.clearTimeout(t)
  }, [])

  if (party.ready && party.isHost) return <Panel party={party} />

  const waiting = party.status === 'idle' || party.status === 'loading' || (party.ready && grace)
  if (waiting) {
    return (
      <Screen title="Kontrol paneli">
        <div className="hs-loading">
          <Spinner />
        </div>
      </Screen>
    )
  }

  return (
    <Screen title="Kontrol paneli">
      <Empty icon="🔑" title="Bu sayfa ev sahibine özel">
        Gecenin düğmeleri burada duruyor. Senin için eğlence ana sayfada.
      </Empty>
      <Button block onClick={() => navigate('home')}>
        Ana sayfaya dön
      </Button>
    </Screen>
  )
}
