import { useParty } from '../lib/store.js'
import { Avatar, Chip, Screen } from '../ui/index.jsx'

const TEAM = { guys: 'Guys', chicks: 'Chicks', joker: 'Joker' }
const TONE = { guys: 'frost', chicks: 'berry', joker: 'gold' }

export default function People() {
  const { players, online, me } = useParty()
  const here = players.filter((p) => online.includes(p.id)).length
  return (
    <Screen title="Kim var?" subtitle={`${players.length} kişi · ${here} kişi şu an uygulamada`}>
      <div className="kn-list">
        {players.map((p) => (
          <div className="kn-list__row" key={p.id}>
            <Avatar player={p} online={online.includes(p.id)} />
            <span className="grow" style={{ fontWeight: 600 }}>
              {p.name}
              {p.id === me?.id && <span className="t-muted"> · sen</span>}
            </span>
            <Chip tone={TONE[p.team]}>{TEAM[p.team]}</Chip>
          </div>
        ))}
      </div>
    </Screen>
  )
}
