import { Component, useEffect } from 'react'
import { claimHost, initParty, useParty } from './lib/store.js'
import { navigate, useRoute } from './lib/router.js'
import { Button, Empty, Spinner, Toaster, toast } from './ui/index.jsx'
import Festive from './ui/Festive.jsx'
import { features } from './features/index.js'
import Join from './screens/Join.jsx'
import Home from './screens/Home.jsx'
import People from './screens/People.jsx'
import Tv from './screens/Tv.jsx'
import Remote from './screens/Remote.jsx'
import Video from './screens/Video.jsx'
import './screens/screens.css'

// After the party (settings.ended) the games close; the gallery, the video and Wrapped stay.
const CLOSED_AFTER = ['game', 'missions', 'arena', 'feed', 'quotes']

/** One broken feature must not take the whole party app down. */
class Boundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error) {
    console.error(error)
  }
  componentDidUpdate(prev) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false })
  }
  render() {
    if (!this.state.failed) return this.props.children
    if (this.props.silent) return null
    return (
      <div className="sc-center">
        <Empty icon="🫠" title="Burada bir şey ters gitti">
          Sayfayı yenilemek genelde çözer.
        </Empty>
        <div className="stack" style={{ width: '100%', maxWidth: 280 }}>
          <Button block onClick={() => window.location.reload()}>
            Yenile
          </Button>
          <Button block variant="secondary" onClick={() => navigate('home')}>
            Ana ekrana dön
          </Button>
        </div>
      </div>
    )
  }
}

function Centered({ children }) {
  return <div className="sc-center">{children}</div>
}

export default function App() {
  const { code, route, rest } = useRoute()
  const party = useParty()

  useEffect(() => {
    if (!code) return
    initParty(code)
    // Host link: #/<code>/host/<key>. Remember the key on this phone, then drop it from the URL.
    if (route === 'host' && rest[0]) {
      const key = rest[0]
      navigate('host', { replace: true })
      claimHost(key).then((ok) =>
        toast(ok ? 'Ev sahibi modu açık' : 'Bu ev sahibi linki geçersiz', { tone: ok ? 'success' : 'error' }),
      )
    }
  }, [code, route, rest])

  // Remote refresh: when the hosts' side announces a newer build than the one this page runs,
  // reload once. Guarded so a cached page can never loop, and never while this phone is on stage.
  const wanted = Math.max(
    Number(party.party?.settings?.build) || 0,
    route === 'tv' ? Number(party.party?.settings?.tv_build) || 0 : 0,
  )
  const singing = party.docs?.karaoke?.data?.current?.playerId === party.me?.id && !!party.me
  useEffect(() => {
    const mine = Number(import.meta.env.VITE_BUILD) || 0
    if (!wanted || !mine || wanted <= mine || singing) return undefined
    let last = 0
    try {
      last = Number(window.sessionStorage.getItem('kn:reloaded')) || 0
    } catch {
      /* private mode */
    }
    if (Date.now() - last < 90000) return undefined
    toast('Yeni sürüm yükleniyor')
    const t = window.setTimeout(async () => {
      try {
        window.sessionStorage.setItem('kn:reloaded', String(Date.now()))
        await fetch(window.location.pathname, { cache: 'reload' })
      } catch {
        /* reload anyway */
      }
      window.location.reload()
    }, 1500)
    return () => window.clearTimeout(t)
  }, [wanted, singing])

  let body
  if (!code) {
    body = (
      <Centered>
        <Empty icon="🎄" title="Kings Night">
          Partiye girmek için kapıdaki QR kodu okut.
        </Empty>
      </Centered>
    )
  } else if (party.status === 'not_found') {
    body = (
      <Centered>
        <Empty icon="🔍" title="Bu parti bulunamadı">
          Link eksik kopyalanmış olabilir. QR kodu yeniden okut.
        </Empty>
      </Centered>
    )
  } else if (party.status === 'error') {
    body = (
      <Centered>
        <Empty icon="📡" title="Bağlanamadık">
          İnternetini kontrol edip tekrar dene.
        </Empty>
        <Button onClick={() => window.location.reload()}>Tekrar dene</Button>
      </Centered>
    )
  } else if (!party.ready || party.code !== code) {
    body = (
      <Centered>
        <Spinner />
      </Centered>
    )
  } else if (route === 'tv') {
    // The big screen in the room: read-only, no login.
    body = (
      <Boundary resetKey={route}>
        <Tv />
      </Boundary>
    )
  } else if (!party.me) {
    // The recap stays open to people who never joined (it gets forwarded after the party).
    const Wrapped = features.wrapped.default
    body =
      route === 'wrapped' && party.party.wrapped_open ? (
        <Boundary resetKey={route}>
          <Wrapped />
        </Boundary>
      ) : (
        <Join />
      )
  } else {
    const ended = !!party.party.settings?.ended
    const feature = ended && CLOSED_AFTER.includes(route) ? null : features[route]
    const Page =
      route === 'people' ? People : route === 'remote' ? Remote : route === 'video' ? Video : feature?.default || Home
    body = (
      <>
        <Boundary resetKey={route}>
          <Page />
        </Boundary>
        {Object.entries(features).map(([name, f]) =>
          f.Overlay && !(ended && CLOSED_AFTER.includes(name)) ? (
            <Boundary key={name} silent>
              <f.Overlay />
            </Boundary>
          ) : null,
        )}
      </>
    )
  }

  return (
    <div className="kn-app">
      {body}
      <Festive />
      <Toaster />
    </div>
  )
}
