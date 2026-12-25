// Shrink a photo on the phone before it travels: longest side 1600 px, JPEG, upright.
import { fitWithin } from './logic.js'

const QUALITY = 0.82
const DECODE_TIMEOUT_MS = 20000

function withTimeout(promise, ms) {
  let timer
  const late = new Promise((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('timeout')), ms)
  })
  return Promise.race([promise, late]).finally(() => window.clearTimeout(timer))
}

/** Decode with the EXIF rotation applied. Resolves { source, w, h, release }. */
async function decode(file) {
  if (typeof window.createImageBitmap === 'function') {
    try {
      const bitmap = await window.createImageBitmap(file, { imageOrientation: 'from-image' })
      if (bitmap.width > 0 && bitmap.height > 0) {
        return { source: bitmap, w: bitmap.width, h: bitmap.height, release: () => bitmap.close?.() }
      }
      bitmap.close?.()
    } catch {
      /* older browsers reject the option or the format: the <img> path below handles both */
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'async'
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = () => reject(new Error('decode'))
      img.src = url
    })
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('decode')
    // An <img> is drawn upright by every current browser (image-orientation: from-image).
    return { source: img, w: img.naturalWidth, h: img.naturalHeight, release: () => URL.revokeObjectURL(url) }
  } catch (err) {
    URL.revokeObjectURL(url)
    throw err
  }
}

/** File from the camera or the gallery -> { blob (JPEG), w, h }. Throws an Error with a Turkish message. */
export async function prepareImage(file) {
  if (!file) throw new Error('Fotoğraf gelmedi, tekrar dene')
  if (file.type && !file.type.startsWith('image/')) throw new Error('Bu bir fotoğraf değil')
  if (file.size === 0) throw new Error('Bu fotoğraf telefona inmemiş. Galeride açıp tekrar dene.')

  let decoded
  try {
    decoded = await withTimeout(decode(file), DECODE_TIMEOUT_MS)
  } catch {
    throw new Error('Bu fotoğraf açılamadı. Kamerayla çekmeyi dene.')
  }

  const canvas = document.createElement('canvas')
  try {
    const { w, h } = fitWithin(decoded.w, decoded.h)
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas')
    ctx.fillStyle = '#000' // JPEG has no transparency
    ctx.fillRect(0, 0, w, h)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(decoded.source, 0, 0, w, h)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
    if (!blob || !blob.size) throw new Error('encode')
    return { blob, w, h }
  } catch {
    throw new Error('Fotoğraf hazırlanamadı, tekrar dene')
  } finally {
    decoded.release()
    // iOS keeps a budget for canvas memory: give it back right away.
    canvas.width = 0
    canvas.height = 0
  }
}
