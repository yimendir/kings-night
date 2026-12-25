// Saving things from the party to the phone: one photo, all photos, the recap video, the Wrapped card.
// On phones the share sheet with the real file is where "Save Image / Save Video" lives; elsewhere the
// file is downloaded.
import { photoUrl } from '../../lib/supabase.js'
import { toast } from '../../ui/index.jsx'

function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 15000)
}

/** Hand files to the phone's share sheet, or download them. Must be called from a tap. */
export async function saveFiles(files, { zipName = 'parti.zip', done = 'İndirildi' } = {}) {
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files })
      return true
    } catch (err) {
      if (err?.name === 'AbortError') return false // the guest closed the sheet
    }
  }
  if (files.length === 1) download(files[0], files[0].name)
  else download(await makeZip(files), zipName)
  toast(done, { tone: 'success' })
  return true
}

export function saveBlob(blob, name, done) {
  return saveFiles([new File([blob], name, { type: blob.type || 'application/octet-stream' })], { done })
}

export async function savePhoto(photo) {
  const url = photoUrl(photo.path)
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error('fetch')
    await saveBlob(await res.blob(), `parti-${String(photo.id).slice(0, 8)}.jpg`, 'Fotoğraf indirildi')
  } catch {
    window.open(url, '_blank', 'noopener') // last resort: the image itself, long-press saves it
  }
}

/** Fetch every photo as a File, a few at a time. onProgress(done, total). */
export async function fetchPhotos(photos, onProgress) {
  const files = new Array(photos.length)
  let next = 0
  let done = 0
  async function worker() {
    while (next < photos.length) {
      const i = next
      next += 1
      const res = await fetch(photoUrl(photos[i].path))
      if (!res.ok) throw new Error('fetch')
      const blob = await res.blob()
      files[i] = new File([blob], `parti-${String(i + 1).padStart(3, '0')}.jpg`, { type: blob.type || 'image/jpeg' })
      done += 1
      onProgress?.(done, photos.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, photos.length) }, worker))
  return files
}

// ---------------------------------------------------------------- a tiny ZIP writer (stored, no compression)

let crcTable = null
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n += 1) {
      let c = n
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export async function makeZip(files) {
  const enc = new TextEncoder()
  const parts = []
  const central = []
  let offset = 0
  for (const file of files) {
    const data = new Uint8Array(await file.arrayBuffer())
    const name = enc.encode(file.name)
    const crc = crc32(data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true) // UTF-8 names
    local.setUint16(8, 0, true) // stored
    local.setUint32(14, crc, true)
    local.setUint32(18, data.length, true)
    local.setUint32(22, data.length, true)
    local.setUint16(26, name.length, true)
    parts.push(local.buffer, name, data)
    const cd = new DataView(new ArrayBuffer(46))
    cd.setUint32(0, 0x02014b50, true)
    cd.setUint16(4, 20, true)
    cd.setUint16(6, 20, true)
    cd.setUint16(8, 0x0800, true)
    cd.setUint32(16, crc, true)
    cd.setUint32(20, data.length, true)
    cd.setUint32(24, data.length, true)
    cd.setUint16(28, name.length, true)
    cd.setUint32(42, offset, true)
    central.push(cd.buffer, name)
    offset += 30 + name.length + data.length
  }
  const cdSize = central.reduce((n, p) => n + (p.byteLength ?? p.length), 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, cdSize, true)
  end.setUint32(16, offset, true)
  return new File([...parts, ...central, end.buffer], 'parti-fotograflari.zip', { type: 'application/zip' })
}
