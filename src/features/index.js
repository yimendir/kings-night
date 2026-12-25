// The feature registry: the shell (routes, home tiles, global overlays) reads everything from here.
import * as game from './game/index.jsx'
import * as missions from './missions/index.jsx'
import * as photos from './photos/index.jsx'
import * as quotes from './quotes/index.jsx'
import * as wrapped from './wrapped/index.jsx'
import * as host from './host/index.jsx'
import * as feed from './feed/index.jsx'
import * as karaoke from './karaoke/index.jsx'
import * as arena from './arena/index.jsx'

export const features = { game, missions, photos, quotes, wrapped, host, feed, karaoke, arena }
