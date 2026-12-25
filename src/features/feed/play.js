// Content and rules for the playful layer of the feed: dares between guests, the host's group task,
// and Noel Baba's commentary. Pure data and functions, no React, no store.

/** Guests can only send one of these: no free text, so it cannot get out of hand. */
export const DARES = [
  { id: 'song', emoji: '🎵', text: 'Bir sonraki şarkıyı sen seç.' },
  { id: 'cheers3', emoji: '🥂', text: 'Üç farklı kişiyle kadeh tokuştur.' },
  { id: 'toast', emoji: '🎤', text: 'Kadeh kaldır, tek cümlelik bir konuşma yap.' },
  { id: 'photo', emoji: '📸', text: 'Benim bir fotoğrafımı çek, galeriye at.' },
  { id: 'group', emoji: '🤳', text: 'En az dört kişilik bir grup fotoğrafı topla.' },
  { id: 'meet', emoji: '👋', text: 'Tanımadığın biriyle tanış, adını bana söyle.' },
  { id: 'snack', emoji: '🍪', text: 'Bana bir kurabiye ya da atıştırmalık getir.' },
  { id: 'refill', emoji: '🍷', text: 'Bardağı boş birini bul, tazele.' },
  { id: 'water', emoji: '💧', text: 'Bir bardak su iç. Evet, su.' },
  { id: 'rps', emoji: '✊', text: 'Benimle taş kağıt makas oyna. Kaybeden bir yudum içer.' },
  { id: 'joke', emoji: '😄', text: 'Bana bildiğin en kötü fıkrayı anlat.' },
  { id: 'gossip', emoji: '👂', text: 'Overheard’a bir cümle yakala.' },
  { id: 'movie', emoji: '🎬', text: 'Üç kişiye en sevdiği yılbaşı filmini sor.' },
  { id: 'host', emoji: '🏠', text: 'Ev sahibine git, bu gece için teşekkür et.' },
  { id: 'sip', emoji: '🍹', text: 'Bir yudum iç, şerefime.' },
  { id: 'selfie', emoji: '🎅', text: 'Benimle bir selfie çek, galeriye at.' },
  // Collab dares: {other} becomes a third guest picked at random when the dare is sent.
  { id: 'c-selfie', emoji: '🤝', collab: true, text: '{other} ile yan yana gel, birlikte bir selfie çekip galeriye atın.' },
  { id: 'c-ask-trip', emoji: '🧭', collab: true, text: 'Git {other} ile konuş: en son nereye seyahat etmiş? Öğren, bana söyle.' },
  { id: 'c-ask-song', emoji: '🎧', collab: true, text: '{other} ile birlikte bu gecenin şarkısını seçin ve çaldırın.' },
  { id: 'c-cheers', emoji: '🥂', collab: true, text: '{other} ile birlikte ev sahibine kadeh kaldırın.' },
  { id: 'c-common', emoji: '🔎', collab: true, text: '{other} ile ortak bir noktanızı bulun, ikiniz gelip bana söyleyin.' },
  { id: 'c-snack', emoji: '🍪', collab: true, text: '{other} ile takas yap: sen kurabiye götür, o sana bir tavsiye versin.' },
  { id: 'c-kings', emoji: '🃏', collab: true, text: '{other} ile birlikte Kings masasına oturun.' },
  { id: 'c-meet', emoji: '👋', collab: true, text: '{other} ile tanış: nereli, ne iş yapıyor, ev sahiplerini nereden tanıyor? Bana anlat.' },
]

/** Ready-made group tasks for the host (the host may also write their own). */
export const GROUP_PRESETS = [
  '🍪 Herkes bir kurabiye alsın, fotoğrafını galeriye atsın.',
  '🥂 Herkes kadehini kaldırsın. Şerefe!',
  '🤳 Herkes yanındakiyle bir selfie çeksin.',
  '💧 Su molası. Herkes bir bardak su içsin.',
  '👋 Herkes bu gece ilk kez gördüğü biriyle tanışsın.',
  '📸 Büyük grup fotoğrafı. Herkes salona!',
]

export const DARE_COOLDOWN_MS = 2 * 60 * 1000 // one dare per sender every two minutes
export const DARE_OPEN_MAX = 2 // nobody carries more than two unanswered dares
export const DARE_TTL_MS = 30 * 60 * 1000 // an unanswered dare quietly lapses

const TICKS = [
  'Kadehler havaya. Sebep aramayın.',
  'Galeriye bakıyorum, bazılarınız hâlâ yok. Bir fotoğraf rica ediyorum.',
  'Su içen var mı? Bir iki kişi görmek istiyorum.',
  'Şu an yanında kim varsa onunla bir selfie. Hemen.',
  'Overheard boş kalmasın. Kulaklar açık.',
  'Birine görev verin. Liste hazır, tek dokunuş.',
  'Bu gece hiç konuşmadığın biri kaldıysa tam zamanı.',
  'Müzik iyi mi? Değilse biri el atsın.',
  'Kings masası sizi bekliyor. Kart kendi kendine çekilmiyor.',
  'Bir fotoğrafa yorum yazın. Sessiz galeri olmaz.',
]

const TICK_MS = 18 * 60 * 1000

function nameOf(playersById, id) {
  return playersById[id]?.name || 'Biri'
}

/**
 * What Noel Baba would say right now. Each line has a `key` that is used as the event's once-key,
 * so when every phone computes the same line only the first write lands.
 */
export function santaLines({ players, playersById, events, photos, quotes, now }) {
  const out = []
  const add = (key, text) => out.push({ key: `santa:${key}`, text })

  if (players.length >= 3) {
    const bucket = Math.floor(now / TICK_MS)
    add(`tick:${bucket}`, TICKS[bucket % TICKS.length])
  }

  if (photos.length >= 1) {
    const first = photos[photos.length - 1]
    add('photo:first', `İlk kare geldi. ${nameOf(playersById, first.player_id)}, gecenin resmi fotoğrafçısı sensin.`)
  }
  for (const n of [50, 25, 10]) {
    if (photos.length >= n) {
      add(`photo:${n}`, `Galeride ${n} fotoğraf oldu. Yarın bakınca güleceksiniz, şimdiden söyleyeyim.`)
      break
    }
  }
  for (const n of [30, 15, 5]) {
    if (quotes.length >= n) {
      add(`quote:${n}`, `Overheard’da ${n} dedikodu birikti. Gece sonunda hepsi açılacak. Bilginize.`)
      break
    }
  }
  if (players.length >= 10) add('crowd:10', 'On kişiyi geçtik. Artık resmen parti.')

  let draws = 0
  let sips = 0
  const sipBy = {}
  let cup = null
  let pair = null
  let dareDone = 0
  for (const e of events) {
    if (e.kind === 'draw') draws += 1
    else if (e.kind === 'drink') {
      const n = Number(e.data?.sips) || 0
      sips += n
      if (e.player_id) sipBy[e.player_id] = (sipBy[e.player_id] || 0) + n
    } else if (e.kind === 'kingscup') cup = e
    else if (e.kind === 'pair_found' && !pair) pair = e
    else if (e.kind === 'dare_done') dareDone += 1
  }
  if (cup) add(`cup:${cup.id}`, `${nameOf(playersById, cup.player_id)} King’s Cup’ı içti. Bir dakikalık saygı duruşu.`)
  if (pair) {
    add(
      'pair:first',
      `${nameOf(playersById, pair.player_id)} ve ${nameOf(playersById, pair.data?.partner)} birbirini buldu. Diğerleri, hâlâ arıyorsunuz.`,
    )
  }
  for (const n of [100, 50, 20]) {
    if (draws >= n) {
      add(`draw:${n}`, `${n} kart çekildi. Deste yoruldu, siz yorulmayın.`)
      break
    }
  }
  for (const n of [150, 80, 30]) {
    if (sips >= n) {
      const top = Object.entries(sipBy).sort((a, b) => b[1] - a[1])[0]
      add(`sips:${n}`, `Toplam ${n} yudumu geçtik. Şu an önde ${nameOf(playersById, top?.[0])} var. Arada su da için.`)
      break
    }
  }
  for (const n of [15, 5]) {
    if (dareDone >= n) {
      add(`dare:${n}`, `${n} görev tamamlandı. Birbirinize iyi davranıyorsunuz, şaşırdım.`)
      break
    }
  }
  return out
}
