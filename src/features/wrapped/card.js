// The Wrapped card: one tall image (1080 x 1920) a guest can save or post. Drawn on a canvas from the
// same stats the slides use.

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function fit(ctx, text, maxWidth, size, weight = 800) {
  let s = size
  do {
    ctx.font = `${weight} ${s}px Inter, -apple-system, "Helvetica Neue", Arial, sans-serif`
    if (ctx.measureText(text).width <= maxWidth) break
    s -= 4
  } while (s > 28)
  return s
}

function wrap(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/)
  const lines = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line)
      line = w
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

export function makeWrappedCard(stats) {
  const W = 1080
  const H = 1920
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  const M = 90
  const font = (weight, size) => `${weight} ${size}px Inter, -apple-system, "Helvetica Neue", Arial, sans-serif`

  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#0b5a3c')
  bg.addColorStop(0.36, '#17906a')
  bg.addColorStop(0.74, '#b42c47')
  bg.addColorStop(1, '#f3c561')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W, 0, 0, W, 0, 1100)
  glow.addColorStop(0, 'rgba(255,255,255,0.24)')
  glow.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = 'rgba(8,16,12,0.28)'
  ctx.fillRect(0, 0, W, H)

  ctx.textBaseline = 'top'
  ctx.fillStyle = '#f3c561'
  ctx.font = font(800, 34)
  ctx.fillText('WRAPPED', M, 150)
  ctx.fillStyle = '#fff'
  const nameSize = fit(ctx, stats.party.name, W - M * 2, 64)
  ctx.font = font(800, nameSize)
  ctx.fillText(stats.party.name, M, 200)
  ctx.font = font(600, 34)
  ctx.fillStyle = 'rgba(255,255,255,0.82)'
  ctx.fillText(stats.party.date || '', M, 200 + nameSize + 18)

  let y = 380
  const me = stats.personal
  const tile = (x, ty, w, h, value, label) => {
    ctx.fillStyle = 'rgba(255,255,255,0.16)'
    rounded(ctx, x, ty, w, h, 36)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = font(800, Math.min(72, fit(ctx, String(value), w - 56, 72)))
    ctx.fillText(String(value), x + 28, ty + 24)
    ctx.font = font(650, 28)
    ctx.fillStyle = 'rgba(255,255,255,0.84)'
    ctx.fillText(label, x + 28, ty + 108)
  }

  if (me) {
    // who
    ctx.fillStyle = 'rgba(255,255,255,0.18)'
    ctx.beginPath()
    ctx.arc(M + 80, y + 80, 80, 0, Math.PI * 2)
    ctx.fill()
    ctx.font = '92px serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(me.person.emoji || '🎄', M + 80, y + 86)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillStyle = '#fff'
    const who = fit(ctx, me.person.name, W - M * 2 - 200, 96)
    ctx.font = font(800, who)
    ctx.fillText(me.person.name, M + 190, y + 80 - who / 2 - 6)
    y += 200

    // award
    ctx.fillStyle = 'rgba(8,16,12,0.5)'
    rounded(ctx, M, y, W - M * 2, 290, 44)
    ctx.fill()
    ctx.fillStyle = '#f3c561'
    ctx.font = font(800, 30)
    ctx.fillText('BU GECENİN UNVANI', M + 44, y + 42)
    ctx.fillStyle = '#fff'
    const title = `${me.award.icon || ''} ${me.award.title}`.trim()
    const ts = fit(ctx, title, W - M * 2 - 88, 84)
    ctx.font = font(800, ts)
    ctx.fillText(title, M + 44, y + 96)
    ctx.font = font(600, 36)
    ctx.fillStyle = 'rgba(255,255,255,0.86)'
    wrap(ctx, me.award.reason || '', W - M * 2 - 88)
      .slice(0, 2)
      .forEach((line, i) => ctx.fillText(line, M + 44, y + 96 + ts + 26 + i * 46))
    y += 320

    // my numbers
    const mine = [
      [me.sips, 'yudum'],
      [me.cards, 'kart'],
      [me.missions, 'görev'],
      [me.points, 'puan'],
      [me.photos, 'fotoğraf'],
      [me.quotes, 'söz'],
    ].filter(([v]) => v > 0)
    const cols = 3
    const gap = 24
    const tw = (W - M * 2 - gap * (cols - 1)) / cols
    mine.slice(0, 6).forEach(([v, label], i) => {
      tile(M + (i % cols) * (tw + gap), y + Math.floor(i / cols) * (164 + gap), tw, 164, v, label)
    })
    y += Math.ceil(Math.min(mine.length, 6) / cols) * (164 + gap) + 16
  }

  // the night
  ctx.fillStyle = '#f3c561'
  ctx.font = font(800, 30)
  ctx.fillText('GECENİN TAMAMI', M, y + 10)
  y += 64
  const t = stats.totals
  const all = [
    [t.people, 'kişi'],
    [t.photos, 'fotoğraf'],
    [t.cards, 'kart'],
    [t.sips, 'yudum'],
  ].filter(([v]) => v > 0)
  const gap = 20
  const n = Math.max(1, all.length)
  const tw = (W - M * 2 - gap * (n - 1)) / n
  all.forEach(([v, label], i) => tile(M + i * (tw + gap), y, tw, 164, v, label))

  ctx.fillStyle = 'rgba(255,255,255,0.8)'
  ctx.font = font(700, 30)
  ctx.textAlign = 'center'
  ctx.fillText('Kings Night', W / 2, H - 130)
  ctx.textAlign = 'left'

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('canvas'))), 'image/png')
  })
}
