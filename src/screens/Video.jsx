// "Gecenin videosu": the recap video of the night, once the hosts have put one up.
import { useState } from 'react'
import { useParty } from '../lib/store.js'
import { mediaUrl } from '../lib/supabase.js'
import { Button, Empty, Screen, toast } from '../ui/index.jsx'
import { saveBlob } from '../features/feed/save.js'

export default function Video() {
  const { party } = useParty()
  const path = party?.settings?.video_v
  // Two taps on purpose: the first downloads the file, the second hands it to the phone, because
  // phones only open the share sheet straight from a tap.
  const [dl, setDl] = useState({ step: 'idle', pct: 0, blob: null })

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

  async function prepare() {
    setDl({ step: 'loading', pct: 0, blob: null })
    try {
      const res = await fetch(url)
      if (!res.ok || !res.body) throw new Error('fetch')
      const total = Number(res.headers.get('content-length')) || 0
      const reader = res.body.getReader()
      const chunks = []
      let got = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        got += value.length
        if (total) setDl((s) => ({ ...s, pct: Math.round((got / total) * 100) }))
      }
      setDl({ step: 'ready', pct: 100, blob: new Blob(chunks, { type: 'video/mp4' }) })
    } catch {
      setDl({ step: 'idle', pct: 0, blob: null })
      toast('Video alınamadı, tekrar dene', { tone: 'error' })
    }
  }

  async function save() {
    const ok = await saveBlob(dl.blob, 'gecenin-videosu.mp4', 'Video indirildi')
    if (ok) setDl({ step: 'idle', pct: 0, blob: null })
  }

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
      {dl.step === 'ready' ? (
        <Button block variant="gold" onClick={save}>
          ⬇ Telefonuma kaydet
        </Button>
      ) : (
        <Button block loading={false} disabled={dl.step === 'loading'} onClick={prepare}>
          {dl.step === 'loading' ? `İndiriliyor… %${dl.pct}` : '⬇ Videoyu indir'}
        </Button>
      )}
      <Button block variant="secondary" onClick={share}>
        Linkini paylaş
      </Button>
    </Screen>
  )
}
