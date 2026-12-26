// TV kumandası: an admin's phone drives the big screen and the night's switches.
// Everything here writes party settings (or resets a game doc); the TV page reacts by itself.
import { useState } from 'react'
import { api, serverNow, useParty } from '../lib/store.js'
import { navigate } from '../lib/router.js'
import { Button, Empty, Screen, toast } from '../ui/index.jsx'
import { arenaOf, resetArena, startArena } from '../features/arena/logic.js'

const MODES = [
  { value: 'auto', label: '✨ Otomatik' },
  { value: 'board', label: '📸 Normal' },
  { value: 'arena', label: '⚔️ Arena' },
  { value: 'overheard', label: '👂 Overheard' },
  { value: 'video', label: '🎬 Video' },
]
const MODE_HINT = {
  auto: 'Kings oynanırken Kings, yoksa QR ve fotoğraflar.',
  arena: 'Televizyon Arena’da sabit. Dövüşler arasında bekleme ekranı durur.',
  board: 'Hep QR, fotoğraflar ve canlı hareketler. Kings başlasa da değişmez.',
  video: 'Gecenin videosu televizyonda tam ekran oynar. Tekrar basarsan baştan başlar.',
  overheard: 'Dev bir “Ne duydun?” daveti ve canlı dedikodu sayacı. İstediğin kadar açık kalır.',
}

function iso(ms) {
  return new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')
}

export default function Remote() {
  const party = useParty()
  const { isHost } = party
  const settings = party.party?.settings || {}
  const arena = arenaOf(party)
  const game = party.docs?.game?.data
  const [busy, setBusy] = useState(null)
  const [breakText, setBreakText] = useState('Tuvalet ve sigara molası')

  if (!isHost) {
    return (
      <Screen title="TV kumandası">
        <Empty icon="📺" title="Bu sayfa ev sahibine özel">
          <div style={{ marginTop: 14 }}>
            <Button variant="secondary" onClick={() => navigate('home')}>
              Ana ekrana dön
            </Button>
          </div>
        </Empty>
      </Screen>
    )
  }

  async function run(key, fn, ok) {
    if (busy) return
    setBusy(key)
    try {
      const res = await fn()
      if (res && res.ok === false && !res.aborted) throw new Error('fail')
      if (ok) toast(ok, { tone: 'success' })
    } catch {
      toast('Olmadı, tekrar dene', { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }
  const set = (patch) => api.host.update({ settings: patch })

  const mode = settings.tv_mode || 'auto'
  const breakOn = !!settings.tv_break
  const kingsOn = game?.status === 'playing'

  return (
    <Screen title="TV kumandası" subtitle="Televizyondaki ekranı buradan yönet">
      <div className="t-label">Televizyon ne göstersin</div>
      <div className="rm-modes">
        {MODES.filter((m) => m.value !== 'video' || settings.video_h).map((m) => (
          <button
            key={m.value}
            type="button"
            className="rm-mode"
            aria-pressed={mode === m.value}
            disabled={!!busy}
            onClick={() =>
              run(
                'mode',
                () => set(m.value === 'video' ? { tv_mode: 'video', tv_video_at: serverNow() } : { tv_mode: m.value }),
                'Televizyon değişti',
              )
            }
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="t-small t-muted">{MODE_HINT[mode]}</p>

      <div className="t-label">Mola ekranı</div>
      {breakOn ? (
        <Button block variant="secondary" loading={busy === 'break'} onClick={() => run('break', () => set({ tv_break: null, tv_break_until: null }), 'Mola bitti')}>
          Molayı bitir
        </Button>
      ) : (
        <>
          <input className="kn-input" value={breakText} maxLength={60} onChange={(e) => setBreakText(e.target.value)} />
          <Button
            block
            variant="berry"
            loading={busy === 'break'}
            disabled={!breakText.trim()}
            onClick={() => run('break', () => set({ tv_break: breakText.trim(), tv_break_until: null }), 'Mola ekranı açıldı')}
          >
            Mola ekranını aç
          </Button>
        </>
      )}

      <div className="t-label">Kings geri sayımı</div>
      <div className="rm-row">
        {[1, 3, 5, 10].map((m) => (
          <Button
            key={m}
            size="sm"
            variant="secondary"
            disabled={!!busy}
            onClick={() =>
              run(
                'count',
                () => {
                  const at = iso(serverNow() + m * 60000)
                  return set({ kings_at: at, tv_break_until: at, tv_break: `Kings ${m} dakika sonra başlıyor` })
                },
                `${m} dakikalık geri sayım başladı`,
              )
            }
          >
            {m} dk
          </Button>
        ))}
        <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run('count', () => set({ kings_at: null, tv_break: null, tv_break_until: null }), 'Geri sayım kalktı')}>
          Kaldır
        </Button>
      </div>

      <div className="t-label">Kings</div>
      <p className="t-small t-muted">{kingsOn ? `Oynanıyor · ${game.drawCount || 0} kart çekildi` : 'Şu an oynanmıyor'}</p>
      {kingsOn && (
        <Button
          block
          variant="danger"
          loading={busy === 'kings'}
          onClick={() =>
            run(
              'kings',
              () => api.putDoc('game', () => ({ v: 1, status: 'idle', turnPlayerId: null, drawCount: 0, kings: 0 })),
              'Kings kapatıldı',
            )
          }
        >
          Kings’i kapat
        </Button>
      )}

      <div className="t-label">Arena</div>
      <p className="t-small t-muted">
        {arena.status === 'playing' ? 'Dövüş sürüyor' : `${arena.lobby.length} kişi hazır`}
      </p>
      <div className="rm-row">
        {arena.status === 'playing' ? (
          <Button size="sm" variant="danger" disabled={!!busy} onClick={() => run('arena', resetArena, 'Dövüş bitirildi')}>
            Dövüşü bitir
          </Button>
        ) : (
          <Button size="sm" variant="gold" disabled={!!busy || arena.lobby.length < 2} onClick={() => run('arena', startArena, 'Dövüş başladı')}>
            Dövüşü başlat
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={() => navigate('arena')}>
          Arena’ya git
        </Button>
      </div>

      <div className="t-label">Wrapped</div>
      <Button
        block
        variant={party.party?.wrapped_open ? 'secondary' : 'gold'}
        loading={busy === 'wrapped'}
        onClick={() =>
          run('wrapped', () => api.host.update({ wrapped_open: !party.party?.wrapped_open }), party.party?.wrapped_open ? 'Wrapped kapandı' : 'Wrapped herkese açıldı')
        }
      >
        {party.party?.wrapped_open ? 'Wrapped’i kapat' : 'Wrapped’i herkese aç'}
      </Button>

      <div className="t-label">Parti bitti modu</div>
      <p className="t-small t-muted">
        {settings.ended
          ? 'Oyunlar kapalı. Telefonlarda yalnızca galeri, video ve Wrapped var.'
          : 'Açarsan Kings, Arena, görevler, canlı akış ve Overheard kapanır. Galeri, video ve Wrapped kalır.'}
      </p>
      <Button
        block
        variant="secondary"
        loading={busy === 'ended'}
        onClick={() => run('ended', () => set({ ended: !settings.ended }), settings.ended ? 'Oyunlar yeniden açıldı' : 'Oyunlar kapandı')}
      >
        {settings.ended ? 'Oyunları yeniden aç' : 'Oyunları kapat'}
      </Button>

      <Button block variant="ghost" onClick={() => navigate('host')}>
        Ev sahibi paneline git
      </Button>
    </Screen>
  )
}
