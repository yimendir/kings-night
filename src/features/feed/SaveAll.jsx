// "Hepsini indir": two taps on purpose. The first fetches every photo (with progress); the second
// hands them to the phone, because phones only open the share sheet straight from a tap.
import { useState } from 'react'
import { toast } from '../../ui/index.jsx'
import { fetchPhotos, saveFiles } from './save.js'
import './feed.css'

export default function SaveAll({ photos }) {
  const [state, setState] = useState({ step: 'idle', done: 0, files: null })
  if (!photos?.length) return null

  async function prepare() {
    setState({ step: 'loading', done: 0, files: null })
    try {
      const files = await fetchPhotos(photos, (done) => setState((s) => ({ ...s, done })))
      setState({ step: 'ready', done: files.length, files })
    } catch {
      setState({ step: 'idle', done: 0, files: null })
      toast('Fotoğraflar alınamadı, tekrar dene', { tone: 'error' })
    }
  }

  async function save() {
    const ok = await saveFiles(state.files, { zipName: 'parti-fotograflari.zip', done: 'Fotoğraflar indirildi' })
    if (ok) setState({ step: 'idle', done: 0, files: null })
  }

  if (state.step === 'loading') {
    return (
      <span className="fd-saveall fd-saveall--busy">
        {state.done} / {photos.length}
      </span>
    )
  }
  if (state.step === 'ready') {
    return (
      <button type="button" className="fd-saveall fd-saveall--ready" onClick={save}>
        ⬇ Kaydet ({state.files.length})
      </button>
    )
  }
  return (
    <button type="button" className="fd-saveall" onClick={prepare}>
      ⬇ Hepsini indir
    </button>
  )
}
