// One component per slide type. Each gets the plain `slide` object built by stats.js.
// All guest-written text is rendered as text nodes only and clamped in CSS.
import { useEffect, useRef, useState } from 'react'
import { Avatar, Button } from '../../ui/index.jsx'
import { photoUrl } from '../../lib/supabase.js'
import { fmt, fmtDuration } from './stats.js'

function prefersReducedMotion() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function length(text) {
  return Array.from(text || '').length
}

/** Big names shrink as they get longer so they never overflow a 375 px screen. */
function nameSize(text) {
  const n = length(text)
  if (n <= 6) return 'xl'
  if (n <= 10) return 'lg'
  if (n <= 15) return 'md'
  return 'sm'
}

/** The party name gets three lines on the opener, so it can stay big for longer. */
function partySize(text) {
  const n = length(text)
  if (n <= 8) return 'xl'
  if (n <= 18) return 'lg'
  if (n <= 30) return 'md'
  return 'sm'
}

function quoteSize(text) {
  const n = length(text)
  if (n <= 38) return 'xl'
  if (n <= 84) return 'lg'
  if (n <= 150) return 'md'
  return 'sm'
}

/** Counts up once when the slide appears. */
function CountUp({ value }) {
  const [reduced] = useState(prefersReducedMotion)
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (reduced) return undefined
    let raf = 0
    const start = performance.now()
    const tick = (now) => {
      const p = Math.min((now - start) / 900, 1)
      setShown(Math.round(value * (1 - (1 - p) ** 3)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, reduced])
  return <span className="t-num">{fmt(reduced ? value : shown)}</span>
}

function Ava({ person, size = 44 }) {
  return <Avatar player={person} size={size} className="wr-ava" />
}

/** The one person a slide is about. Rendered as a fragment so each line animates in on its own. */
function Hero({ person, stat, note }) {
  return (
    <>
      <Ava person={person} size={76} />
      <h2 className="wr-name" data-size={nameSize(person.name)}>
        {person.name}
      </h2>
      {stat && <div className="wr-stat">{stat}</div>}
      {note && <p className="wr-note">{note}</p>}
    </>
  )
}

function Row({ rank, person, value }) {
  return (
    <div className="wr-row">
      {rank != null && <span className="wr-row__rank">{rank}</span>}
      <Ava person={person} size={40} />
      <span className="wr-row__name">{person.name}</span>
      {value && <span className="wr-row__value">{value}</span>}
    </div>
  )
}

function PairRow({ a, b, meta, top }) {
  return (
    <div className="wr-pair" data-top={top ? 'true' : undefined}>
      <span className="wr-pair__avas">
        <Ava person={a} size={38} />
        <Ava person={b} size={38} />
      </span>
      <span className="wr-pair__names">
        {a.name} <i>&amp;</i> {b.name}
      </span>
      {meta && <span className={top ? 'wr-pill' : 'wr-pair__meta'}>{meta}</span>}
    </div>
  )
}

/** Remote photo with a soft placeholder until it has loaded. */
function Photo({ path }) {
  const [state, setState] = useState('loading')
  const ref = useRef(null)
  useEffect(() => {
    const img = ref.current
    if (img?.complete) setState(img.naturalWidth > 0 ? 'ready' : 'error')
  }, [])
  return (
    <div className="wr-photo" data-state={state}>
      <img
        ref={ref}
        src={photoUrl(path)}
        alt=""
        draggable={false}
        decoding="async"
        onLoad={() => setState('ready')}
        onError={() => setState('error')}
      />
    </div>
  )
}

// ---------------------------------------------------------------- slides

function Opener({ slide }) {
  return (
    <section className="wr-slide wr-slide--opener">
      <div className="wr-eyebrow">Wrapped</div>
      <div className="wr-spacer" />
      <h1 className="wr-name wr-name--party" data-size={partySize(slide.name)}>
        {slide.name}
      </h1>
      <div className="wr-stat wr-stat--soft">{slide.date ? `${slide.date} · gecenin özeti` : 'Gecenin özeti'}</div>
      <div className="wr-spacer" />
      {slide.headline.length > 0 && (
        <div className="wr-headline">
          {slide.headline.map((item) => (
            <div key={item.label} className="wr-headline__item">
              <div className="wr-headline__num">
                <CountUp value={item.value} />
              </div>
              <div className="wr-headline__label">{item.label}</div>
            </div>
          ))}
        </div>
      )}
      <div className="wr-hint">Devam etmek için dokun</div>
    </section>
  )
}

function Numbers({ slide }) {
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">Rakamlarla</div>
      <h2 className="wr-h1">Bu gece neler oldu?</h2>
      <div className="wr-grid wr-stagger">
        {slide.tiles.map((tile) => (
          <div key={tile.label} className="wr-tile">
            <span className="wr-tile__icon" aria-hidden="true">
              {tile.icon}
            </span>
            <div>
              <div className="wr-tile__num">
                <CountUp value={tile.value} />
              </div>
              <div className="wr-tile__label">{tile.label}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function Sips({ slide }) {
  const [first, ...rest] = slide.top
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">En çok yudum</div>
      <div className="wr-spacer" />
      <Hero person={first.person} stat={`${fmt(first.value)} yudum`} note="Bardağı hiç boş kalmadı." />
      <div className="wr-spacer wr-spacer--2" />
      {rest.length > 0 && (
        <div className="wr-rows wr-stagger">
          {rest.map((row, i) => (
            <Row key={row.person.id ?? i} rank={i + 2} person={row.person} value={`${fmt(row.value)} yudum`} />
          ))}
        </div>
      )}
    </section>
  )
}

function Targeted({ slide }) {
  const { top, picker } = slide
  if (!top) {
    return (
      <section className="wr-slide">
        <div className="wr-eyebrow">En çok seçen</div>
        <div className="wr-spacer" />
        <Hero person={picker.person} stat={`${fmt(picker.value)} kez seçti`} note="Kart ondaysa herkes tetikteydi." />
        <div className="wr-spacer wr-spacer--2" />
      </section>
    )
  }
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">En çok seçilen</div>
      <div className="wr-spacer" />
      <Hero person={top.person} stat={`${fmt(top.value)} kez seçildi`} note="Herkesin aklına önce o geldi." />
      <div className="wr-spacer wr-spacer--2" />
      {picker && (
        <div className="wr-rows">
          <div className="wr-caption">En çok seçen</div>
          <Row person={picker.person} value={`${fmt(picker.value)} kez`} />
        </div>
      )}
    </section>
  )
}

function KingsCup({ slide }) {
  const [first, ...rest] = slide.drinkers
  const solo = rest.length === 0 && first.value === 1
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">King&apos;s Cup</div>
      <div className="wr-spacer" />
      <div className="wr-emoji" aria-hidden="true">
        👑
      </div>
      <h2 className="wr-name" data-size={nameSize(first.person.name)}>
        {first.person.name}
      </h2>
      <div className="wr-stat">{first.value > 1 ? `Kupayı ${fmt(first.value)} kez içti` : 'Kupayı o içti'}</div>
      <p className="wr-note">{solo ? 'Son King ona çıktı. Gerisi tarih.' : 'Bu gece kupa birden fazla kez doldu.'}</p>
      <div className="wr-spacer wr-spacer--2" />
      {rest.length > 0 && (
        <div className="wr-rows wr-stagger">
          {rest.map((row, i) => (
            <Row key={row.person.id ?? i} person={row.person} value={row.value > 1 ? `${fmt(row.value)} kupa` : 'kupa'} />
          ))}
        </div>
      )}
    </section>
  )
}

function Seven({ slide }) {
  const { person, value } = slide.top
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">Seven is heaven</div>
      <div className="wr-spacer" />
      <Hero
        person={person}
        stat={value > 1 ? `${fmt(value)} kez sona kaldı` : 'Eli en son kalkan'}
        note="Gökyüzüne en son o uzandı. Acelesi yoktu."
      />
      <div className="wr-spacer wr-spacer--2" />
    </section>
  )
}

function Rules({ slide }) {
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">Gecenin kuralları</div>
      <h2 className="wr-h1">Kural kuraldır.</h2>
      <div className="wr-cards wr-stagger">
        {slide.rules.map((rule, i) => (
          <div key={i} className="wr-rule">
            <div className="wr-rule__text">{rule.text}</div>
            <div className="wr-rule__by">{rule.person.name}</div>
          </div>
        ))}
      </div>
      {slide.more > 0 && <div className="wr-more">+{fmt(slide.more)} kural daha</div>}
    </section>
  )
}

function Mates({ slide }) {
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">Mate</div>
      <h2 className="wr-h1">Biri içti, diğeri de.</h2>
      <div className="wr-cards wr-stagger">
        {slide.pairs.map((pair, i) => (
          <PairRow key={i} a={pair.a} b={pair.b} meta={pair.count > 1 ? `${fmt(pair.count)} kez` : null} />
        ))}
      </div>
      {slide.more > 0 && <div className="wr-more">+{fmt(slide.more)} ikili daha</div>}
    </section>
  )
}

function missionStat(row) {
  const count = `${fmt(row.count)} görev`
  return row.points > 0 ? `${fmt(row.points)} puan · ${count}` : count
}

function Missions({ slide }) {
  const [first, ...rest] = slide.top
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">Görev şampiyonu</div>
      <div className="wr-spacer" />
      <Hero person={first.person} stat={missionStat(first)} note="Gizli görevleri kimse fark etmeden bitirdi." />
      <div className="wr-spacer wr-spacer--2" />
      {rest.length > 0 && (
        <div className="wr-rows wr-stagger">
          {rest.map((row, i) => (
            <Row
              key={row.person.id ?? i}
              rank={i + 2}
              person={row.person}
              value={row.points > 0 ? `${fmt(row.points)} puan` : `${fmt(row.count)} görev`}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function Pairs({ slide }) {
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">İkililer</div>
      <h2 className="wr-h1">Birbirini bulanlar</h2>
      <div className="wr-cards wr-stagger">
        {slide.pairs.map((pair, i) => (
          <PairRow
            key={i}
            a={pair.a}
            b={pair.b}
            top={pair.fastest}
            meta={
              pair.fastest
                ? pair.elapsedMs != null
                  ? `En hızlı · ${fmtDuration(pair.elapsedMs)}`
                  : 'İlk bulan'
                : pair.elapsedMs != null
                  ? fmtDuration(pair.elapsedMs)
                  : null
            }
          />
        ))}
      </div>
      {slide.more > 0 && <div className="wr-more">+{fmt(slide.more)} ikili daha</div>}
    </section>
  )
}

function Learned({ slide }) {
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">Görevlerden</div>
      <h2 className="wr-h1">Bu gece öğrendiklerimiz</h2>
      <div className="wr-cards wr-stagger">
        {slide.items.map((item, i) => (
          <div key={i} className="wr-rule">
            {item.title && <div className="wr-rule__q">{item.title}</div>}
            <div className="wr-rule__text">{item.answer}</div>
            <div className="wr-rule__by">{item.person.name} öğrendi</div>
          </div>
        ))}
      </div>
    </section>
  )
}

function Quote({ slide }) {
  const { quote } = slide
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">
        Gecenin sözleri · {slide.index}/{slide.count}
      </div>
      <div className="wr-spacer" />
      <div className="wr-quote__mark" aria-hidden="true">
        “
      </div>
      <blockquote className="wr-quote__text" data-size={quoteSize(quote.text)}>
        {quote.text}
      </blockquote>
      {quote.saidBy && <div className="wr-quote__said">{quote.saidBy}</div>}
      <div className="wr-spacer wr-spacer--2" />
      <div className="wr-quote__by">
        <Ava person={quote.by} size={30} />
        <span>
          <b>{quote.by.name}</b> duydu
        </span>
      </div>
    </section>
  )
}

function QuotesAll({ slide }) {
  return (
    <section className="wr-slide wr-slide--list">
      <div className="wr-eyebrow">Overheard</div>
      <h2 className="wr-h1">Hepsi · {fmt(slide.total)} söz</h2>
      <div className="wr-scroll">
        {slide.quotes.map((quote) => (
          <div key={quote.id} className="wr-qrow">
            <div className="wr-qrow__text">“{quote.text}”</div>
            <div className="wr-qrow__by">
              {quote.saidBy ? `${quote.saidBy} · ` : ''}
              {quote.by.name} duydu
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function Photos({ slide }) {
  return (
    <section className="wr-slide wr-slide--photos">
      <div className="wr-photos__head">
        <div className="wr-eyebrow">Gecenin kareleri</div>
        <span className="wr-pill wr-pill--glass">{fmt(slide.total)} fotoğraf</span>
      </div>
      <div className="wr-collage" data-n={slide.photos.length}>
        {slide.photos.map((photo) => (
          <Photo key={photo.id} path={photo.path} />
        ))}
      </div>
    </section>
  )
}

function Awards({ slide }) {
  const mine = slide.awards.filter((a) => slide.meId != null && a.playerId === slide.meId)
  const others = slide.awards.filter((a) => !mine.includes(a))
  return (
    <section className="wr-slide wr-slide--list">
      <div className="wr-eyebrow">Ödül töreni</div>
      <h2 className="wr-h1">Herkese bir unvan</h2>
      <div className="wr-scroll">
        {[...mine, ...others].map((award) => (
          <div key={award.playerId} className="wr-award" data-me={mine.includes(award) ? 'true' : undefined}>
            <Ava person={award.person} size={44} />
            <div className="wr-award__body">
              <div className="wr-award__title">{award.title}</div>
              <div className="wr-award__who">
                <b>{award.person.name}</b> · {award.reason}
              </div>
            </div>
            <span className="wr-award__icon" aria-hidden="true">
              {award.icon}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

function Personal({ slide }) {
  const { me } = slide
  const tiles = [
    { value: me.sips, label: 'yudum' },
    { value: me.cards, label: 'kart' },
    { value: me.missions, label: 'görev' },
    { value: me.points, label: 'puan' },
    { value: me.photos, label: 'fotoğraf' },
    { value: me.quotes, label: 'söz' },
  ].filter((t) => t.value > 0)
  return (
    <section className="wr-slide">
      <div className="wr-eyebrow">Senin gecen</div>
      <div className="wr-me">
        <Ava person={me.person} size={52} />
        <div className="wr-me__name">{me.person.name}</div>
      </div>
      <div className="wr-badge">
        <div className="wr-badge__head">
          <span className="wr-badge__label">Bu gecenin unvanı</span>
          <span className="wr-badge__icon" aria-hidden="true">
            {me.award.icon}
          </span>
        </div>
        <div className="wr-badge__title">{me.award.title}</div>
        <div className="wr-badge__reason">{me.award.reason}</div>
      </div>
      {tiles.length > 0 && (
        <div className="wr-mini" data-n={Math.min(tiles.length, 3)}>
          {tiles.map((tile) => (
            <div key={tile.label} className="wr-mini__item">
              <div className="wr-mini__num t-num">{fmt(tile.value)}</div>
              <div className="wr-mini__label">{tile.label}</div>
            </div>
          ))}
        </div>
      )}
      {(me.mates.length > 0 || me.partners.length > 0) && (
        <div className="wr-lines">
          {me.mates.length > 0 && (
            <div className="wr-line">
              <span>Mate</span>
              <b>{me.mates.join(', ')}</b>
            </div>
          )}
          {me.partners.length > 0 && (
            <div className="wr-line">
              <span>Bulduğun kişi</span>
              <b>{me.partners.join(', ')}</b>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function Closer({ slide, onShare, onReplay, onSave }) {
  return (
    <section className="wr-slide wr-slide--closer">
      <div className="wr-eyebrow">{slide.name}</div>
      <div className="wr-spacer" />
      <div className="wr-emoji" aria-hidden="true">
        🎄
      </div>
      <h2 className="wr-name" data-size="lg">
        Teşekkürler
      </h2>
      <p className="wr-note">Gece bitti, hikâyesi burada kaldı.</p>
      <div className="wr-spacer wr-spacer--2" />
      <div className="wr-actions">
        <Button block size="lg" onClick={onSave}>
          ⬇ Wrapped kartımı indir
        </Button>
        <Button block variant="secondary" onClick={onShare}>
          Linki paylaş
        </Button>
        <button type="button" className="wr-glassbtn" onClick={onReplay}>
          Baştan izle
        </button>
      </div>
    </section>
  )
}

const SLIDES = {
  opener: Opener,
  numbers: Numbers,
  sips: Sips,
  targeted: Targeted,
  kingscup: KingsCup,
  seven: Seven,
  rules: Rules,
  mates: Mates,
  missions: Missions,
  pairs: Pairs,
  learned: Learned,
  quote: Quote,
  'quotes-all': QuotesAll,
  photos: Photos,
  awards: Awards,
  personal: Personal,
  closer: Closer,
}

export default function Slide({ slide, onShare, onReplay, onSave }) {
  const Component = SLIDES[slide.type]
  if (!Component) return null
  return <Component slide={slide} onShare={onShare} onReplay={onReplay} onSave={onSave} />
}
