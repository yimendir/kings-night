import { useState } from 'react'
import { photoUrl } from '../../lib/supabase.js'
import { Avatar, Button, Card, Chip } from '../../ui/index.jsx'
import { TEAM_LABEL, clock, saidByName } from './stats.js'

/** Quiet label above each group, with the section's one accent colour as a dot. */
export function Section({ label, accent, aside, children }) {
  return (
    <section className="hs-section">
      <div className="hs-section__head">
        <span className="t-label hs-section__label">
          {accent && <span className={`hs-dot hs-dot--${accent}`} />}
          {label}
        </span>
        {aside && <span className="t-small t-muted t-num">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

// ---------------------------------------------------------------- 2. live status

export function LiveStats({ stats }) {
  const cells = [
    [stats.guests, 'misafir'],
    [stats.online, 'çevrimiçi', true],
    [stats.draws, 'kart çekildi'],
    [stats.photos, 'fotoğraf'],
    [stats.quotes, 'cümle'],
    [stats.missionsDone, 'görev tamam'],
  ]
  return (
    <div className="hs-stats">
      {cells.map(([value, label, live]) => (
        <div className="hs-stat" key={label}>
          <div className="hs-stat__num t-num">{value}</div>
          <div className="hs-stat__label">
            {live && <span className="hs-pulse" />}
            {label}
          </div>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- 3. card game

export function GameCard({ game, busy, onSkip, onReset }) {
  const locked = busy != null
  // kept short on purpose: it shares one 375 px row with the status chip (cards drawn is in "Şu an")
  const meta = [`${game.seated} kişi masada`]
  if (game.kings != null) meta.push(`${game.kings}/4 Kral`)

  let turnLine = null
  if (game.turn) {
    if (game.turn.removed) turnLine = 'Partiden çıkarıldı, sırayı geç'
    else if (!game.turn.in_game) turnLine = 'Ara verdi, sırayı geç'
    else if (!game.turnOnline) turnLine = 'Çevrimdışı görünüyor'
    else turnLine = 'Çevrimiçi'
  }

  return (
    <Card className="hs-card">
      <div className="row-between">
        <Chip tone={game.playing ? 'berry' : undefined}>{game.playing ? 'Oynanıyor' : 'Beklemede'}</Chip>
        <span className="t-small t-muted t-num hs-clip">{meta.join(' · ')}</span>
      </div>

      {game.turn ? (
        <div className="hs-turn">
          <Avatar player={game.turn} size={52} online={game.turnOnline} />
          <div className="grow">
            <div className="t-label">Sıra</div>
            <div className="hs-turn__name hs-clip">{game.turn.name}</div>
            <div className={`t-small ${game.turnAway ? 'hs-warn' : 't-muted'}`}>{turnLine}</div>
          </div>
        </div>
      ) : (
        <p className="t-small t-muted hs-card__text">
          {game.seated
            ? 'Henüz kimse kart çekmedi. İlk kartla birlikte sıra burada görünür.'
            : 'Masada kimse yok. Misafirler Kings’e girince burada görünür.'}
        </p>
      )}

      <div className="hs-actions">
        <Button
          variant="secondary"
          loading={busy === 'skip'}
          disabled={locked || !game.turnId}
          onClick={onSkip}
        >
          Sırayı geç
        </Button>
        <Button variant="danger" disabled={locked} onClick={onReset}>
          Oyunu sıfırla
        </Button>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------- 4. pair rounds

export function PairCard({ pairs, guests, busy, onStart }) {
  const started = clock(pairs.startedAt)
  const pct = pairs.total ? Math.round((pairs.found / pairs.total) * 100) : 0
  return (
    <Card className="hs-card">
      {pairs.round > 0 ? (
        <>
          <div className="row-between">
            <div className="hs-big t-num">{pairs.round}. tur</div>
            {started && <Chip tone="frost">Başlangıç {started}</Chip>}
          </div>
          <div className="hs-progress">
            <div className="row-between">
              <span className="t-small">
                <strong className="t-num">
                  {pairs.found} / {pairs.total}
                </strong>{' '}
                kişi eşini buldu
              </span>
              {pairs.total > 0 && pairs.found === pairs.total && <span className="t-small hs-frost">Herkes buldu</span>}
            </div>
            <div className="hs-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <span style={{ width: `${pct}%` }} />
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="hs-big">Henüz tur yok</div>
          <p className="t-small t-muted hs-card__text">
            Başlatınca herkesin telefonuna gizli bir eş düşer. Kim kimin eşi, konuşarak bulacaklar.
          </p>
        </>
      )}
      <Button block className="hs-frostbtn" disabled={busy != null || guests < 2} onClick={onStart}>
        Yeni eş turu başlat
      </Button>
      {guests < 2 && <p className="t-small t-faint t-center">Tur için en az 2 misafir lazım.</p>}
    </Card>
  )
}

// ---------------------------------------------------------------- 5. wrapped

export function WrappedCard({ open, busy, onOpen, onClose, onPreview }) {
  const locked = busy != null
  if (open) {
    return (
      <Card tone="gold" className="hs-card hs-wrapped hs-wrapped--live">
        <div className="hs-wrapped__state">
          <span className="hs-live" />
          Yayında
        </div>
        <div className="t-title">Wrapped herkese açık</div>
        <p className="hs-wrapped__text">Herkes gecenin özetini ve yakalanan cümleleri görebiliyor.</p>
        <div className="hs-actions">
          <Button className="hs-ink" disabled={locked} onClick={onPreview}>
            Önizle
          </Button>
          <Button className="hs-inkghost" disabled={locked} onClick={onClose}>
            Tekrar kapat
          </Button>
        </div>
      </Card>
    )
  }
  return (
    <Card className="hs-card hs-wrapped">
      <div className="hs-wrapped__state hs-wrapped__state--off">Kapalı</div>
      <div className="t-title">Gecenin özeti</div>
      <p className="t-small t-muted hs-card__text">
        Açtığın an herkesin telefonuna düşer. Gecenin sonuna sakla.
      </p>
      <Button block size="lg" variant="gold" disabled={locked} onClick={onOpen}>
        Wrapped’i herkese aç
      </Button>
      <Button block variant="ghost" disabled={locked} onClick={onPreview}>
        Önizle
      </Button>
    </Card>
  )
}

// ---------------------------------------------------------------- 6. guests

export function GuestList({ guests, onlineSet, meId, onPick }) {
  if (!guests.length) {
    return (
      <Card className="hs-card">
        <p className="t-small t-muted t-center hs-card__text">Henüz kimse katılmadı. QR’ı göster, gelsinler.</p>
      </Card>
    )
  }
  return (
    <div className="kn-list">
      {guests.map((p) => {
        const online = !p.removed && onlineSet.has(p.id)
        return (
          <button
            key={p.id}
            type="button"
            className={`kn-list__row hs-guest${p.removed ? ' hs-guest--removed' : ''}`}
            onClick={() => onPick(p.id)}
          >
            <Avatar player={p} size={44} online={online} />
            <span className="grow hs-guest__text">
              <span className="hs-guest__name hs-clip">
                {p.name}
                {p.id === meId && <span className="t-faint"> · sen</span>}
              </span>
              <span className="t-small t-muted">
                {TEAM_LABEL[p.team] || 'Takımsız'}
                {!p.removed && !online && ' · çevrimdışı'}
              </span>
            </span>
            {p.removed ? (
              <Chip tone="berry">çıkarıldı</Chip>
            ) : (
              <Chip tone={p.in_game ? 'pine' : undefined}>{p.in_game ? 'masada' : 'ara verdi'}</Chip>
            )}
            <span className="hs-chev" aria-hidden="true">
              ›
            </span>
          </button>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- 7. moderation

const PHOTO_PAGE = 12
const QUOTE_PAGE = 20

function Disclosure({ open, onToggle, icon, title, count, children }) {
  return (
    <div className="hs-fold">
      <button type="button" className="kn-list__row hs-fold__head" aria-expanded={open} onClick={onToggle}>
        <span className="hs-fold__icon" aria-hidden="true">
          {icon}
        </span>
        <span className="grow hs-fold__title">{title}</span>
        <span className="t-small t-muted t-num">{count}</span>
        <span className={`hs-chev${open ? ' hs-chev--open' : ''}`} aria-hidden="true">
          ›
        </span>
      </button>
      {open && <div className="hs-fold__body">{children}</div>}
    </div>
  )
}

export function Moderation({ quotes, photos, playersById, onQuote, onPhoto }) {
  const [openQuotes, setOpenQuotes] = useState(false)
  const [openPhotos, setOpenPhotos] = useState(false)
  const [quoteLimit, setQuoteLimit] = useState(QUOTE_PAGE)
  const [photoLimit, setPhotoLimit] = useState(PHOTO_PAGE)

  return (
    <div className="kn-list">
      <Disclosure
        open={openQuotes}
        onToggle={() => setOpenQuotes((v) => !v)}
        icon="💬"
        title="Yakalanan cümleler"
        count={quotes.length}
      >
        {quotes.length === 0 ? (
          <p className="t-small t-muted hs-fold__empty">Henüz kimse bir şey yakalamadı.</p>
        ) : (
          <>
            <p className="t-small t-faint hs-fold__hint">Misafirlere sürpriz: ekranına bakan yokken aç.</p>
            {quotes.slice(0, quoteLimit).map((q) => {
              const by = playersById[q.player_id]?.name
              const said = saidByName(q, playersById)
              return (
                <div className="hs-quote" key={q.id}>
                  <div className="grow">
                    <div className="hs-quote__text">“{q.text}”</div>
                    <div className="t-small t-muted hs-quote__meta">
                      {[said && `Söyleyen: ${said}`, by && `Yakalayan: ${by}`, clock(q.created_at)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <button type="button" className="hs-del" onClick={() => onQuote(q.id)} aria-label="Cümleyi sil">
                    Sil
                  </button>
                </div>
              )
            })}
            {quotes.length > quoteLimit && (
              <Button block size="sm" variant="ghost" onClick={() => setQuoteLimit((n) => n + QUOTE_PAGE)}>
                Daha fazla göster ({quotes.length - quoteLimit})
              </Button>
            )}
          </>
        )}
      </Disclosure>

      <Disclosure
        open={openPhotos}
        onToggle={() => setOpenPhotos((v) => !v)}
        icon="📸"
        title="Fotoğraflar"
        count={photos.length}
      >
        {photos.length === 0 ? (
          <p className="t-small t-muted hs-fold__empty">Henüz fotoğraf yok.</p>
        ) : (
          <>
            <p className="t-small t-faint hs-fold__hint">Kaldırmak istediğine dokun.</p>
            <div className="hs-thumbs">
              {photos.slice(0, photoLimit).map((p) => (
                <button
                  type="button"
                  className="hs-thumb"
                  key={p.id}
                  onClick={() => onPhoto(p.id)}
                  aria-label={`${playersById[p.player_id]?.name || 'Bir misafir'} çekti, ${clock(p.created_at)}`}
                >
                  <img src={photoUrl(p.path)} alt="" loading="lazy" decoding="async" draggable={false} />
                </button>
              ))}
            </div>
            {photos.length > photoLimit && (
              <Button block size="sm" variant="ghost" onClick={() => setPhotoLimit((n) => n + PHOTO_PAGE * 2)}>
                Daha fazla göster ({photos.length - photoLimit})
              </Button>
            )}
          </>
        )}
      </Disclosure>
    </div>
  )
}

// ---------------------------------------------------------------- 8. party name

export function PartyName({ name, code, busy, onEdit }) {
  return (
    <Card className="hs-card hs-name">
      <div className="row-between">
        <div className="grow">
          <div className="hs-name__value hs-clip">{name}</div>
          <div className="t-small t-muted">Parti kodu: {code}</div>
        </div>
        <Button size="sm" variant="secondary" className="hs-tap" disabled={busy != null} onClick={onEdit}>
          Düzenle
        </Button>
      </div>
    </Card>
  )
}
