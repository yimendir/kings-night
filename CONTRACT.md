# Kings Night: build contract

A phone-only web app for a house party tonight (about 15 guests, mixed group, many don't know each
other). Guests scan a QR code, type their name, and land on a home screen of tiles:

| Tile | Route | Folder | What it is |
| --- | --- | --- | --- |
| Kings | `game` | `src/features/game` | The classic "Kings" drinking card game ("six for chicks"), digital |
| Görevim | `missions` | `src/features/missions` | Secret personal side missions + "find your pair" |
| Fotoğraf | `photos` | `src/features/photos` | Take a photo, it goes to the shared party archive |
| Duydum | `quotes` | `src/features/quotes` | Write down a sentence you overheard |
| Wrapped | `wrapped` | `src/features/wrapped` | End-of-night recap slides, unlocked by the host |
| Host | `host` | `src/features/host` | Host-only control panel (QR, players, rounds, wrapped switch) |

There is **no TV**: every phone is a full client. No chat. No AI voice.

## Stack

Vite + React 19, plain JavaScript (`.jsx`), plain CSS. No router library, no state library, no CSS
framework, no new npm dependencies (ask nobody: just don't add any; `qrcode` is already installed for
the host panel). Backend is Supabase, but **feature code never imports supabase**: use `src/lib/store.js`.

## Ownership

You own exactly the folder(s) named in your brief. Do not edit anything else: `src/lib`, `src/ui`,
`src/screens`, `src/App.jsx`, `src/features/index.js`, other features. If you need a helper or a
component that does not exist, create it inside your own folder. Other agents are writing the other
folders at the same time.

## Feature module shape

`src/features/<name>/index.jsx` must export:

```jsx
export default function Screen() {}          // the full page for the route (required)
export function Overlay() {}                 // optional: mounted on EVERY screen once the guest has joined
                                             //   (use for alerts that must reach people wherever they are)
export function tile(party) {}               // optional: returns { subtitle?, badge?, highlight? } for the home tile
                                             //   subtitle: short live status line, badge: small counter/label,
                                             //   highlight: true makes the tile pulse (e.g. "your turn")
```

`party` is the same object `useParty()` returns. `tile` is called during render: keep it pure and cheap.

## Shared state: `src/lib/store.js`

```js
import { useParty, getParty, api, serverNow, useSignal, onSignal } from '../../lib/store.js'
import { photoUrl } from '../../lib/supabase.js'
import { navigate, useRoute, partyUrl } from '../../lib/router.js'
```

`useParty()` (hook) / `getParty()` (outside React) return:

```
{
  ready, status, code,
  party: { code, name, wrapped_open, settings, created_at, rev },
  me,                // my player row, or null
  players,           // joined, not removed, in join order
  gamePlayers,       // players with in_game === true (sitting in the card game)
  playersById,       // every player incl. removed ones: use it to resolve ids in old events
  docs,              // { [key]: { version, data } }  shared JSON docs
  events,            // append-only log, oldest first
  missions,          // all mission rows of the party
  photos,            // newest first
  quotes,            // newest first
  isHost,
  online,            // player ids that have the page open right now
}
```

Rows are plain objects with snake_case keys, exactly as stored:

```
player  { id, name, team: 'guys'|'chicks'|'joker', emoji, seat, in_game, removed, created_at }
event   { id, kind, player_id, ref, data, once_key, created_at }
mission { id, player_id, kind, round, title, detail, data, status: 'active'|'done'|'skipped'|'expired', points, created_at, done_at }
photo   { id, player_id, path, w, h, caption, created_at }     // image URL = photoUrl(photo.path)
quote   { id, player_id, text, said_by, created_at }
```

Writes (all async, all throw an `Error` on failure: catch and `toast(err.message, { tone: 'error' })`):

```js
api.updateMe({ name?, team?, emoji?, in_game? })
api.updatePlayer(id, patch)

// Shared JSON doc with compare-and-swap. updater gets a private copy (or null) and returns the new
// doc, or undefined to abort. It is re-run with fresh data if another phone wrote first: no side effects.
const { ok, data, aborted } = await api.putDoc('game', (doc) => ({ ...doc, turn: 3 }))

// Append-only log. playerId defaults to me. onceKey makes an event idempotent (duplicates dropped).
await api.addEvent({ kind, playerId?, ref?, data?, onceKey? })
await api.addEvents([{...}, {...}])          // one round trip; resolves the rows really inserted

await api.addMissions([{ playerId, kind, round?, title, detail?, data?, status?, points? }])
await api.updateMission(id, { status?, points?, title?, detail?, data? })   // data replaces the object

await api.addPhoto(blob, { caption?, w?, h? })   // blob: resized JPEG/WebP/PNG, max 8 MB
await api.deletePhoto(id)
await api.addQuote({ text, saidBy? })            // text max 280 chars, saidBy max 40
await api.deleteQuote(id)

await api.host.update({ name?, wrapped_open?, settings? })   // host only
await api.host.setRemoved(playerId, true|false)              // host only

api.signal('name', payload)        // fire-and-forget to the other open phones, NOT stored, not echoed to self
useSignal('name', (payload, fromPlayerId) => {})

serverNow()                        // ms on the server clock: use for countdowns all phones agree on
```

State stays fresh by itself (broadcast nudge + 2.5 s poll). Never poll, never call supabase. A change
made on one phone shows on the others within roughly 0.2 to 2.5 seconds: design for that. Anything that
must be fair between phones (who tapped last) uses event `created_at`/`id` order, which the server assigns.

Concurrency rule: state that several phones may change at the same moment is either an **event**
(append-only, cannot conflict) or goes through **`api.putDoc`** (retries on conflict). Never
read-then-write any other way.

Honest-client model: there is no per-player auth. Any phone can technically read any row. That is fine
for a party; just never *show* a guest something that is meant to be secret from them.

## Events other features rely on (emit them exactly like this)

Card game (`ref` = the draw id, a short unique string you generate per drawn card):

| kind | player_id | data |
| --- | --- | --- |
| `draw` | who drew | `{ rank: 'A','2'..'10','J','Q','K','JOKER', suit: 'S','H','D','C' or null, n }` (n = running draw number) |
| `drink` | who drinks | `{ sips: number, why: string, by: playerId or null }` (`why`: the rank, or `'mate'`, `'rule'`, `'qm'`, `'kingscup'`) |
| `pick` | who chose | `{ target: playerId, rank }` |
| `mate` | who drew the 8 | `{ mate: playerId }` |
| `rule` | rule author | `{ text }` |
| `qm` | new Question Master | `{}` |
| `tap` | who tapped | `{}` with `onceKey: 'tap:<drawId>:<playerId>'` (reaction race) |
| `kingscup` | who drank the cup | `{}` |

Missions:

| kind | player_id | ref | data |
| --- | --- | --- | --- |
| `mission_done` | who finished | mission id | `{ kind, title, points }` |
| `pair_found` | each of the two | `pair:<round>` | `{ partner: playerId, round, points }` |
| `pair_miss` | who guessed wrong | `pair:<round>` | `{ guessed: playerId, round }` |

Docs: `docs.game.data` must contain at least `{ status: 'idle'|'playing', turnPlayerId, drawCount, kings }`
(the game feature owns the rest). `docs.pairs.data` = `{ round, startedAt }` (missions feature owns it).

Cross-feature functions (exact names and signatures, no arguments, they read `getParty()` themselves):

```js
// src/features/game/logic.js
export async function resetGame()       // fresh shuffled deck, same players
export async function skipTurn()        // pass the turn to the next player (someone is away)
// src/features/missions/logic.js
export async function startPairRound()  // deals a new "find your pair" round to everyone; resolves { ok, round, pairs }
```

## Design system: `src/ui`

```js
import { Screen, Button, Card, Chip, Avatar, PlayerPicker, Segment, Sheet, Empty, Spinner, toast, haptic, celebrate } from '../../ui/index.jsx'
```

Read `src/ui/index.jsx` and `src/ui/ui.css` before writing UI. Use the CSS variables (`--bg`, `--surface`,
`--text`, `--muted`, `--pine`, `--berry`, `--gold`, `--frost`, `--g-pine`, `--g-berry`, `--g-gold`,
`--g-frost`, `--g-night`, `--g-aurora`, `--r-md`, `--r-lg`, `--ease`) and the type classes (`t-display`,
`t-title`, `t-h2`, `t-small`, `t-label`, `t-muted`). Put your own CSS in one file in your folder and prefix
every class with your feature prefix (given in your brief) so nothing collides.

Look and feel the hosts asked for: **clean and minimal like a modern fintech app (think Revolut): big
confident type, lots of space, rounded cards, one clear action per screen, restrained motion. Christmas
comes from the palette and gradients (pine green, berry red, gold, frost blue on a near-black pine
background), not from clutter.** A few emoji as icons are fine; no clip-art, no snowflake borders, no
drop shadows on text. Full-bleed gradient hero moments are welcome for the big beats (a drawn card, a
reveal). Every screen must look finished on a 375 px wide phone and respect the safe areas. Tap targets
at least 44 px. Loading and empty states for everything.

## Copy

All UI text is **Turkish**, casual, short, confident, like a friend who is fun but not trying too hard.
The classic English card names stay in English as titles ("Six is chicks", "Waterfall") because the
hosts played this on Erasmus; the explanation under them is Turkish. Use "yudum" for drinks (works for
any drink, alcohol or not). Never write anything about ex-partners, relationships, flirting, kissing,
bodies or anything sexual. Nothing that humiliates or corners a person. Nothing that reads like a
team-building exercise. If a line makes you wince, cut it.

## Checking your work

Do not start a dev server and do not use a browser: the lead runs the integrated app on real viewports.
Verify with a build into your own scratch folder (other agents build at the same time):

```bash
npx vite build --outDir /private/tmp/claude-501/s/416133027490/scratchpad/build-<yourname> --emptyOutDir
npx oxlint src/features/<yourfolder>
```

If the build fails because of a file outside your folder, someone else is mid-edit: wait a minute and
retry, and only fix errors in your own files. Test pure logic (shuffling, pairing, stats) with a quick
`node` script against your own module where you can.

Finish with a short report: files written, what you verified, anything the lead must wire or decide,
and any assumption you made that could be wrong.
