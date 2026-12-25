import { useState } from 'react'
import { api, useParty } from '../lib/store.js'
import { Avatar, Button, Segment, Sheet, toast } from '../ui/index.jsx'

export const EMOJIS = ['🎄', '🎅', '🤶', '🦌', '⛄', '🎁', '🥂', '🍷', '⭐', '🔥', '🍪', '🧦', '❄️', '🕯️', '🍊', '🧣']

export const TEAMS = [
  { value: 'guys', label: 'Guys' },
  { value: 'chicks', label: 'Chicks' },
  { value: 'joker', label: 'Joker' },
]

const TEAM_HINT = {
  guys: 'Five is guys: 5 çıkınca sen içersin.',
  chicks: 'Six is chicks: 6 çıkınca sen içersin.',
  joker: '5’te de 6’da da içmezsin. Joker kartı çıkınca çift içersin.',
}

/** Name, team and emoji fields, shared by the join screen and the profile sheet. */
export function ProfileFields({ value, onChange, autoFocus }) {
  const set = (patch) => onChange({ ...value, ...patch })
  return (
    <div className="stack" style={{ '--gap': '18px' }}>
      <label className="stack" style={{ '--gap': '8px' }}>
        <span className="t-label">Adın</span>
        <input
          className="kn-input"
          value={value.name}
          maxLength={24}
          autoFocus={autoFocus}
          autoComplete="given-name"
          autoCapitalize="words"
          enterKeyHint="done"
          placeholder="Herkes seni nasıl çağırıyor?"
          onChange={(e) => set({ name: e.target.value })}
        />
      </label>

      <div className="stack" style={{ '--gap': '8px' }}>
        <span className="t-label">Takımın</span>
        <Segment options={TEAMS} value={value.team} onChange={(team) => set({ team })} />
        <span className="t-small t-muted">{TEAM_HINT[value.team] || 'Kart oyununda 5 ve 6 çıkınca kimin içeceğini bu belirler.'}</span>
      </div>

      <div className="stack" style={{ '--gap': '8px' }}>
        <span className="t-label">Simgen</span>
        <div className="sc-emojis">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              className="sc-emoji"
              aria-pressed={value.emoji === e}
              onClick={() => set({ emoji: e })}
            >
              {e}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function Join() {
  const { party, players } = useParty()
  const [form, setForm] = useState(() => ({
    name: '',
    team: '',
    emoji: EMOJIS[Math.floor(Math.random() * EMOJIS.length)],
  }))
  const [busy, setBusy] = useState(false)
  const [twin, setTwin] = useState(null)

  const name = form.name.trim()

  async function create() {
    setBusy(true)
    try {
      await api.join({ name, team: form.team, emoji: form.emoji })
    } catch (err) {
      toast(err.message === 'party_full' ? 'Parti dolu görünüyor' : 'Giremedik, tekrar dene', { tone: 'error' })
      setBusy(false)
    }
  }

  function submit(e) {
    e?.preventDefault()
    if (!name || !form.team || busy) return
    const same = players.find((p) => p.name.trim().toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))
    if (same) setTwin(same)
    else create()
  }

  return (
    <form className="sc-join" onSubmit={submit}>
      <div className="sc-join__hero">
        <div className="sc-join__glow" aria-hidden="true" />
        <span className="t-label sc-join__kicker">{players.length ? `${players.length} kişi içeride` : 'İlk gelen sensin'}</span>
        <span className="sc-join__santa" aria-hidden="true">
          🎅
        </span>
        <h1 className="t-display">{party?.name || 'Kings Night'}</h1>
        <p className="sc-join__lead">Kartını çek, görevini saklı tut, geceyi yakala.</p>
      </div>

      <div className="sc-join__form">
        <ProfileFields value={form} onChange={setForm} />
      </div>

      <div className="kn-screen__foot">
        <Button block size="lg" type="submit" disabled={!name || !form.team} loading={busy}>
          Partiye gir
        </Button>
      </div>

      <Sheet open={!!twin} onClose={() => setTwin(null)} title={`${twin?.name} zaten içeride`}>
        {twin && (
          <div className="stack" style={{ '--gap': '14px' }}>
            <div className="row">
              <Avatar player={twin} size={52} />
              <p className="t-muted grow">
                Bu isimle biri partiye girmiş. Telefon ya da tarayıcı değiştirdiysen kaldığın yerden devam edebilirsin.
              </p>
            </div>
            <Button
              block
              onClick={() => {
                api.adopt(twin.id)
                setTwin(null)
              }}
            >
              O benim, devam et
            </Button>
            <Button
              block
              variant="secondary"
              onClick={() => {
                setTwin(null)
                create()
              }}
            >
              Hayır, ben başka biriyim
            </Button>
          </div>
        )}
      </Sheet>
    </form>
  )
}
