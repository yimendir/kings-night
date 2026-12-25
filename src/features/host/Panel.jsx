import { useCallback, useMemo, useState } from 'react'
import { api } from '../../lib/store.js'
import { navigate, partyUrl } from '../../lib/router.js'
import { photoUrl } from '../../lib/supabase.js'
import { Screen, Sheet, celebrate } from '../../ui/index.jsx'
import { resetGame, skipTurn } from '../game/logic.js'
import { startPairRound } from '../missions/logic.js'
import { useActions } from './hooks.js'
import { clock, gameSummary, guestList, headline, liveStats, pairResultText, pairSummary, saidByName } from './stats.js'
import QrCard from './QrCard.jsx'
import { GameCard, GuestList, LiveStats, Moderation, PairCard, PartyName, Section, WrappedCard } from './Sections.jsx'
import { ConfirmSheet, GuestBody, TextSheet } from './Sheets.jsx'

const noop = () => {}

/**
 * The whole control panel. All sheet state lives here as one small object ({ type, id? }), and
 * every sheet reads its subject live from the party by id: a background refresh re-renders the
 * page but never closes a sheet, and a subject that disappears (the other host deleted the same
 * quote) simply closes its sheet.
 */
export default function Panel({ party }) {
  const { code, me, players, gamePlayers, playersById, docs, missions, photos, quotes, online } = party
  const { busy, run } = useActions()
  const [sheet, setSheet] = useState(null)
  const close = useCallback(() => setSheet(null), [])
  const is = (type) => sheet?.type === type

  const name = party.party?.name || 'Kings Night'
  const wrappedOpen = !!party.party?.wrapped_open
  const url = partyUrl(code)

  const onlineSet = useMemo(() => new Set(online), [online])
  const stats = useMemo(
    () => liveStats({ players, online, docs, photos, quotes, missions }),
    [players, online, docs, photos, quotes, missions],
  )
  const game = useMemo(
    () => gameSummary({ docs, gamePlayers, playersById, online }),
    [docs, gamePlayers, playersById, online],
  )
  const pairs = useMemo(() => pairSummary({ docs, missions }), [docs, missions])
  const guests = useMemo(() => guestList(playersById), [playersById])

  const guest = is('guest') ? playersById[sheet.id] || null : null
  const quote = is('quote') ? quotes.find((q) => q.id === sheet.id) || null : null
  const photo = is('photo') ? photos.find((p) => p.id === sheet.id) || null : null

  // ---- actions (each one: lock, spinner on its button, toast for success or failure)

  const doSkip = () => run('skip', () => skipTurn(), { success: 'Sıra bir sonrakine geçti' })

  const doReset = async () => {
    if (await run('reset', () => resetGame(), { success: 'Deste karıldı, oyun baştan' })) close()
  }

  const doPairs = async () => {
    const ok = await run(
      'pairs',
      async () => {
        const res = await startPairRound()
        if (!res || res.ok === false) {
          throw new Error(typeof res?.message === 'string' ? res.message : 'Tur başlatılamadı, tekrar dene')
        }
        return res
      },
      { success: pairResultText },
    )
    if (ok) close()
  }

  const doWrapped = async (open) => {
    const ok = await run(open ? 'wrapped-open' : 'wrapped-close', () => api.host.update({ wrapped_open: open }), {
      success: open ? 'Wrapped herkese açıldı' : 'Wrapped kapatıldı',
    })
    if (!ok) return
    close()
    if (open) celebrate()
  }

  const doName = async (value) => {
    if (await run('name', () => api.host.update({ name: value }), { success: 'Parti adı güncellendi' })) close()
  }

  const doDeleteQuote = async () => {
    if (!quote) return
    const { id } = quote
    if (await run('quote', () => api.deleteQuote(id), { success: 'Cümle silindi' })) close()
  }

  const doDeletePhoto = async () => {
    if (!photo) return
    const { id } = photo
    if (await run('photo', () => api.deletePhoto(id), { success: 'Fotoğraf silindi' })) close()
  }

  const guestHandlers = guest && {
    onTable: async (inGame) => {
      const ok = await run('guest-table', () => api.updatePlayer(guest.id, { in_game: inGame }), {
        success: inGame ? `${guest.name} masaya döndü` : `${guest.name} ara verdi`,
      })
      if (ok) close()
    },
    onRename: async (value) => {
      const ok = await run('guest-rename', () => api.updatePlayer(guest.id, { name: value }), {
        success: `Adı ${value} oldu`,
      })
      if (ok) close()
    },
    onRemoved: async (removed) => {
      const ok = await run(
        removed ? 'guest-remove' : 'guest-restore',
        () => api.host.setRemoved(guest.id, removed),
        { success: removed ? `${guest.name} partiden çıkarıldı` : `${guest.name} partiye döndü` },
      )
      if (ok) close()
    },
  }

  const openGuest = useCallback((id) => setSheet({ type: 'guest', id }), [])
  const openQuote = useCallback((id) => setSheet({ type: 'quote', id }), [])
  const openPhoto = useCallback((id) => setSheet({ type: 'photo', id }), [])

  const photoBy = photo ? playersById[photo.player_id]?.name : null
  const quoteBy = quote ? playersById[quote.player_id]?.name : null
  const quoteSaid = quote ? saidByName(quote, playersById) : ''

  return (
    <Screen title="Kontrol paneli" subtitle={headline(players, online)}>
      <div className="hs-page" lang="tr">
        <QrCard url={url} name={name} />

        <Section label="Şu an">
          <LiveStats stats={stats} />
        </Section>

        <Section label="Kings" accent="berry">
          <GameCard game={game} busy={busy} onSkip={doSkip} onReset={() => setSheet({ type: 'reset' })} />
        </Section>

        <Section label="Eş turu" accent="frost">
          <PairCard pairs={pairs} guests={players.length} busy={busy} onStart={() => setSheet({ type: 'pairs' })} />
        </Section>

        <Section label="Wrapped" accent="gold">
          <WrappedCard
            open={wrappedOpen}
            busy={busy}
            onOpen={() => setSheet({ type: 'wrapped-open' })}
            onClose={() => setSheet({ type: 'wrapped-close' })}
            onPreview={() => navigate('wrapped')}
          />
        </Section>

        <Section
          label="Misafirler"
          accent="pine"
          aside={players.length ? `${players.length} kişi · ${gamePlayers.length} masada` : null}
        >
          <GuestList guests={guests} onlineSet={onlineSet} meId={me?.id} onPick={openGuest} />
        </Section>

        <Section label="Moderasyon">
          <Moderation
            quotes={quotes}
            photos={photos}
            playersById={playersById}
            onQuote={openQuote}
            onPhoto={openPhoto}
          />
        </Section>

        <Section label="Parti">
          <PartyName name={name} code={code} busy={busy} onEdit={() => setSheet({ type: 'name' })} />
        </Section>
      </div>

      {/* ---- sheets ---- */}

      <ConfirmSheet
        open={is('reset')}
        onClose={close}
        title="Oyun sıfırlansın mı?"
        confirmLabel="Evet, sıfırla"
        actionKey="reset"
        busy={busy}
        onConfirm={doReset}
      >
        <p>
          Yeni karılmış bir deste gelir, şu anki el yarıda biter. Masadakiler aynı kalır. Bu geri alınamaz.
        </p>
        {game.draws > 0 && <p className="t-muted">Şu ana kadar {game.draws} kart çekildi.</p>}
      </ConfirmSheet>

      <ConfirmSheet
        open={is('pairs')}
        onClose={close}
        title="Yeni eş turu başlasın mı?"
        confirmLabel="Evet, başlat"
        variant="primary"
        actionKey="pairs"
        busy={busy}
        onConfirm={doPairs}
      >
        <p>Herkesin telefonuna yeni bir gizli eş düşer.</p>
        {pairs.round > 0 &&
          (pairs.open > 0 ? (
            <p className="hs-warn">
              {pairs.round}. turda eşini henüz bulamayan {pairs.open} kişi var. Onların görevi biter, o turdan puan
              alamazlar.
            </p>
          ) : (
            <p className="t-muted">{pairs.round}. turda bulunmamış eş kalmadı, rahat başlat.</p>
          ))}
      </ConfirmSheet>

      <ConfirmSheet
        open={is('wrapped-open')}
        onClose={close}
        title="Wrapped herkese açılsın mı?"
        confirmLabel="Evet, herkese aç"
        variant="gold"
        actionKey="wrapped-open"
        busy={busy}
        onConfirm={() => doWrapped(true)}
      >
        <p>Herkes gecenin özetini ve yakalanan tüm cümleleri görecek.</p>
        <p className="t-muted">
          Şu an {stats.quotes} cümle ve {stats.photos} fotoğraf var. Sürpriz bir kere olur, doğru anı bekle.
        </p>
      </ConfirmSheet>

      <ConfirmSheet
        open={is('wrapped-close')}
        onClose={close}
        title="Wrapped kapatılsın mı?"
        confirmLabel="Evet, kapat"
        variant="secondary"
        actionKey="wrapped-close"
        busy={busy}
        onConfirm={() => doWrapped(false)}
      >
        <p>Özet herkes için tekrar kilitlenir. Görenler gördü, ama istediğin zaman yeniden açabilirsin.</p>
      </ConfirmSheet>

      <ConfirmSheet
        open={!!quote}
        onClose={close}
        title="Bu cümle silinsin mi?"
        confirmLabel="Evet, sil"
        actionKey="quote"
        busy={busy}
        onConfirm={doDeleteQuote}
      >
        <blockquote className="hs-quotebox">“{quote?.text}”</blockquote>
        <p className="t-small t-muted">
          {[quoteSaid && `Söyleyen: ${quoteSaid}`, quoteBy && `Yakalayan: ${quoteBy}`, clock(quote?.created_at)]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p>Listeden ve Wrapped’ten kalkar. Geri alınamaz.</p>
      </ConfirmSheet>

      <ConfirmSheet
        open={!!photo}
        onClose={close}
        title="Bu fotoğraf silinsin mi?"
        confirmLabel="Evet, sil"
        actionKey="photo"
        busy={busy}
        onConfirm={doDeletePhoto}
      >
        {photo && (
          <div className="hs-photobox">
            <img src={photoUrl(photo.path)} alt="" decoding="async" />
          </div>
        )}
        <p className="t-small t-muted">
          {[photoBy && `Çeken: ${photoBy}`, clock(photo?.created_at)].filter(Boolean).join(' · ')}
        </p>
        {photo?.caption && <p className="t-small">{photo.caption}</p>}
        <p>Arşivden ve Wrapped’ten kalkar. Geri alınamaz.</p>
      </ConfirmSheet>

      <Sheet open={!!guest} onClose={busy ? noop : close}>
        {guest && (
          <GuestBody
            key={guest.id}
            player={guest}
            isMe={guest.id === me?.id}
            isOnline={onlineSet.has(guest.id)}
            isTurn={game.turnId === guest.id}
            busy={busy}
            handlers={guestHandlers}
            onClose={close}
          />
        )}
      </Sheet>

      <TextSheet
        open={is('name')}
        onClose={close}
        title="Parti adı"
        label="Herkesin ana ekranında görünür"
        initial={name}
        maxLength={40}
        placeholder="Kings Night"
        actionKey="name"
        busy={busy}
        onSave={doName}
      />
    </Screen>
  )
}
