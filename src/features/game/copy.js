// Words and tiny helpers shared by the game screens. No React in here.
import { SUIT_GLYPH } from './rules.js'

export function cx(...parts) {
  return parts.filter(Boolean).join(' ')
}

const TEXT_STYLE = '\uFE0E' // keeps ♥ and friends from turning into emoji on phones

export function suitGlyph(suit) {
  return suit ? SUIT_GLYPH[suit] + TEXT_STYLE : ''
}

export const STAR = `★${TEXT_STYLE}`


export function nameOf(playersById, id, fallback = 'Biri') {
  return playersById?.[id]?.name || fallback
}

export function namesOf(playersById, ids, max = 3) {
  const names = ids.map((id) => nameOf(playersById, id))
  if (names.length <= max) return names.join(', ')
  return `${names.slice(0, max).join(', ')} +${names.length - max}`
}

/** One line about how the last card ended, for the table. */
export function lastSummary(last, playersById) {
  const by = nameOf(playersById, last.by)
  if (last.skipped) return `${by} pas geçti`
  switch (last.rank) {
    case 'A':
      return 'Herkes içti'
    case '2':
      return `${by} → ${nameOf(playersById, last.target)} · 2 yudum`
    case '3':
      return `${by} · 2 yudum`
    case '4':
    case '9':
    case '10':
      return `${nameOf(playersById, last.target)} · 1 yudum`
    case '5':
      return 'Guys · 1 yudum'
    case '6':
      return 'Chicks · 1 yudum'
    case '7':
      return last.losers?.length ? `${namesOf(playersById, last.losers)} · 1 yudum` : 'Herkes yetişti'
    case '8':
      return `${by} + ${nameOf(playersById, last.target)} artık mate`
    case 'J':
      return `“${last.text}”`
    case 'Q':
      return `Question Master: ${by}`
    case 'K':
      return last.kingNo >= 4 ? `${by} kupayı içti` : `${last.kingNo}. King · ${by} kupaya döktü`
    case 'JOKER':
      return 'Herkes kadeh kaldırdı'
    default:
      return by
  }
}

/** Why I am drinking, for the alert. `e` is a drink event. */
export function drinkLine(e, playersById) {
  const why = e.data?.why
  const by = e.data?.by ? playersById?.[e.data.by]?.name : null
  switch (why) {
    case '2':
      return by ? `${by} seni seçti` : 'Two is you'
    case '3':
      return 'Three is me'
    case '4':
      return 'Yere en son sen dokundun'
    case '5':
      return 'Five is guys'
    case '6':
      return 'Six is chicks'
    case '7':
      return 'Seven is heaven · geç kaldın'
    case '9':
      return 'Kafiye sende koptu'
    case '10':
      return 'Kategoride takıldın'
    case 'A':
      return 'Waterfall · herkes içiyor'
    case 'JOKER':
      return 'Cheers · kadehler havaya'
    case 'kingscup':
      return 'King’s Cup senin'
    case 'mate':
      return by ? `Mate’in ${by} içti, sen de` : 'Mate’in içti, sen de'
    case 'rule':
      return e.data?.note ? `Kuralı bozdun: ${e.data.note}` : 'Kuralı bozdun'
    case 'qm':
      return 'Question Master’a cevap verdin'
    default:
      return by ? `${by} seni seçti` : 'Sıra sende, iç'
  }
}
