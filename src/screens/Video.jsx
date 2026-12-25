// "Gecenin videosu": the recap video of the night, once the hosts have put one up.
import { useParty } from '../lib/store.js'
import { mediaUrl } from '../lib/supabase.js'
import { Button, Empty, Screen, toast } from '../ui/index.jsx'

export default function Video() {
  const { party } = useParty()
  const path = party?.settings?.video_v
  if (!path) {
    return (
      <Screen title="Gecenin videosu">
        <Empty icon="🎬" title="Henüz hazır değil">
          Video hazır olunca burada olacak.
        </Empty>
      </Screen>
    )
  }
  const url = mediaUrl(path)
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: party.name, url })
      else {
        await navigator.clipboard.writeText(url)
        toast('Link kopyalandı', { tone: 'success' })
      }
    } catch {
      /* cancelled */
    }
  }
  return (
    <Screen title="Gecenin videosu" subtitle={party.name}>
      <video className="vd-player" src={url} controls playsInline preload="metadata" />
      <Button block onClick={share}>
        Videoyu paylaş
      </Button>
      <a className="vd-link" href={url} download target="_blank" rel="noopener noreferrer">
        Telefonuna indir
      </a>
    </Screen>
  )
}
