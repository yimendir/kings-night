// Save a party photo to the phone. On phones this opens the share sheet with the real file, which is
// where "Save Image" lives; elsewhere it downloads the file.
import { photoUrl } from '../../lib/supabase.js'
import { toast } from '../../ui/index.jsx'

export async function savePhoto(photo) {
  const url = photoUrl(photo.path)
  const name = `parti-${String(photo.id).slice(0, 8)}.jpg`
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error('fetch')
    const blob = await res.blob()
    const file = new File([blob], name, { type: blob.type || 'image/jpeg' })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] })
        return
      } catch (err) {
        if (err?.name === 'AbortError') return // the guest closed the sheet
      }
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 8000)
    toast('Fotoğraf indirildi', { tone: 'success' })
  } catch {
    // last resort: open the image itself, long-press saves it
    window.open(url, '_blank', 'noopener')
  }
}
