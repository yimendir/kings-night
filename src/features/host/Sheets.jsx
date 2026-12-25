import { useEffect, useRef, useState } from 'react'
import { Avatar, Button, Chip, Sheet } from '../../ui/index.jsx'
import { useKeyboardInset } from './hooks.js'
import { TEAM_LABEL } from './stats.js'

const ARM_MS = 450
const noop = () => {}

/**
 * The confirm step in front of everything destructive or party-wide.
 * - `busy` is the panel-wide action key (or null): while anything runs the sheet cannot be closed
 *   and its buttons are disabled; `actionKey` says which key is this sheet's own (spinner).
 * - The confirm button ignores taps for the first moments after the sheet opens, so the second
 *   half of a double tap on the button that opened it cannot land on "yes".
 */
export function ConfirmSheet({
  open,
  onClose,
  title,
  children,
  confirmLabel,
  variant = 'danger',
  actionKey,
  busy,
  onConfirm,
}) {
  const armedAt = useRef(0)
  useEffect(() => {
    if (open) armedAt.current = performance.now() + ARM_MS
  }, [open])

  const confirm = () => {
    if (busy || performance.now() < armedAt.current) return
    onConfirm()
  }

  return (
    <Sheet open={open} onClose={busy ? noop : onClose} title={title}>
      <div className="hs-confirm" lang="tr">
        <div className="hs-confirm__body">{children}</div>
        <Button
          block
          size="lg"
          variant={variant}
          loading={busy != null && busy === actionKey}
          disabled={busy != null}
          onClick={confirm}
        >
          {confirmLabel}
        </Button>
        <Button block variant="ghost" disabled={busy != null} onClick={onClose}>
          Vazgeç
        </Button>
      </div>
    </Sheet>
  )
}

/**
 * A sheet with one text field. The draft lives in local state that is filled once, when the
 * sheet opens, so live party updates never overwrite what the host is typing.
 */
export function TextSheet({ open, onClose, title, label, initial, maxLength, placeholder, actionKey, busy, onSave }) {
  return (
    <Sheet open={open} onClose={busy ? noop : onClose} title={title}>
      {open && (
        <TextForm
          label={label}
          initial={initial}
          maxLength={maxLength}
          placeholder={placeholder}
          actionKey={actionKey}
          busy={busy}
          onSave={onSave}
          onCancel={onClose}
        />
      )}
    </Sheet>
  )
}

function TextForm({ label, initial, maxLength, placeholder, actionKey, busy, onSave, onCancel, cancelLabel = 'Vazgeç' }) {
  const [value, setValue] = useState(initial || '')
  const inset = useKeyboardInset()
  const clean = value.trim().replace(/\s+/g, ' ')
  const canSave = clean.length > 0 && clean !== (initial || '').trim() && busy == null

  const submit = (e) => {
    e.preventDefault()
    if (canSave) onSave(clean)
  }

  return (
    <form className="hs-form" lang="tr" onSubmit={submit} style={inset ? { paddingBottom: inset } : undefined}>
      <label className="hs-form__field">
        <span className="t-label">{label}</span>
        <input
          className="kn-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={maxLength}
          placeholder={placeholder}
          autoFocus
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="done"
        />
      </label>
      <Button block size="lg" type="submit" loading={busy != null && busy === actionKey} disabled={!canSave}>
        Kaydet
      </Button>
      <Button block variant="ghost" type="button" disabled={busy != null} onClick={onCancel}>
        {cancelLabel}
      </Button>
    </form>
  )
}

/**
 * Everything the hosts can do to one guest. Mounted with key={player.id} while its sheet is open,
 * so `mode` survives live updates and resets for the next guest.
 * handlers: { onTable(bool), onRename(name), onRemoved(bool) } each start a panel action.
 */
export function GuestBody({ player, isMe, isOnline, isTurn, busy, handlers, onClose }) {
  const [mode, setMode] = useState('main') // main | rename | remove
  const locked = busy != null
  const armedAt = useRef(0)

  const askRemove = () => {
    armedAt.current = performance.now() + ARM_MS
    setMode('remove')
  }

  if (mode === 'rename') {
    return (
      <TextForm
        label={`${player.name} için yeni ad`}
        initial={player.name}
        maxLength={24}
        placeholder="Ad"
        actionKey="guest-rename"
        busy={busy}
        onSave={handlers.onRename}
        onCancel={() => setMode('main')}
        cancelLabel="Geri"
      />
    )
  }

  if (mode === 'remove') {
    return (
      <div className="hs-confirm" lang="tr">
        <div className="hs-confirm__body">
          <p className="hs-confirm__lead">{player.name} partiden çıkarılsın mı?</p>
          <p>
            Kart oyunundan ve listelerden düşer. Çektiği fotoğraflar ve yazdıkları kalır. İstersen buradan geri
            alırsın.
          </p>
        </div>
        <Button
          block
          size="lg"
          variant="danger"
          loading={busy === 'guest-remove'}
          disabled={locked}
          onClick={() => {
            if (performance.now() >= armedAt.current) handlers.onRemoved(true)
          }}
        >
          Evet, çıkar
        </Button>
        <Button block variant="ghost" disabled={locked} onClick={() => setMode('main')}>
          Vazgeç
        </Button>
      </div>
    )
  }

  return (
    <div className="hs-guestsheet" lang="tr">
      <div className="hs-guestsheet__head">
        <Avatar player={player} size={56} online={isOnline && !player.removed} />
        <div className="grow">
          <div className="t-h2 hs-clip">{player.name}</div>
          <div className="t-small t-muted">
            {[TEAM_LABEL[player.team], isMe ? 'bu sensin' : null, isOnline ? 'çevrimiçi' : 'çevrimdışı']
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
        {player.removed ? (
          <Chip tone="berry">çıkarıldı</Chip>
        ) : (
          <Chip tone={player.in_game ? 'pine' : undefined}>{player.in_game ? 'masada' : 'ara verdi'}</Chip>
        )}
      </div>

      {isTurn && !player.removed && player.in_game && (
        <p className="hs-note">Şu an sıra onda. Masadan kaldırırsan Kings kartından “Sırayı geç”e de bas.</p>
      )}

      <div className="hs-guestsheet__actions">
        {player.removed ? (
          <Button
            block
            variant="pine"
            loading={busy === 'guest-restore'}
            disabled={locked}
            onClick={() => handlers.onRemoved(false)}
          >
            Partiye geri al
          </Button>
        ) : (
          <Button
            block
            variant="secondary"
            loading={busy === 'guest-table'}
            disabled={locked}
            onClick={() => handlers.onTable(!player.in_game)}
          >
            {player.in_game ? 'Masadan kaldır (ara versin)' : 'Masaya geri al'}
          </Button>
        )}
        <Button block variant="secondary" disabled={locked} onClick={() => setMode('rename')}>
          Adını değiştir
        </Button>
        {!player.removed && !isMe && (
          <Button block variant="danger" disabled={locked} onClick={askRemove}>
            Partiden çıkar
          </Button>
        )}
        <Button block variant="ghost" disabled={locked} onClick={onClose}>
          Kapat
        </Button>
      </div>
    </div>
  )
}
