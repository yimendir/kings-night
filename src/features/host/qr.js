// Turns a URL into one SVG path. Drawing the modules ourselves (instead of an <img> or a canvas)
// keeps the code razor sharp at any size, which is what makes it scan instantly at the door.
import QRCode from 'qrcode'

export const QUIET = 4 // modules of white around the code: the QR spec minimum

/** Returns { size, box, path } (box = size plus the quiet zone), or null when the text cannot be encoded. */
export function buildQr(text) {
  if (!text) return null
  let qr
  try {
    qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
  } catch {
    return null
  }
  const { size, data } = qr.modules
  let path = ''
  for (let y = 0; y < size; y += 1) {
    let x = 0
    while (x < size) {
      if (!data[y * size + x]) {
        x += 1
        continue
      }
      let run = 1
      while (x + run < size && data[y * size + x + run]) run += 1
      path += `M${x + QUIET} ${y + QUIET}h${run}v1h-${run}z`
      x += run
    }
  }
  return { size, box: size + QUIET * 2, path }
}
