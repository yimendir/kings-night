// Görevim: secret side missions and "find your pair".
//   pure.js      words, mission pool, pairing, points, view derivations (no imports, node-tested)
//   logic.js     every write: startPairRound, guessPair, completeSolo, skipSolo, tend
//   Screen.jsx   the page          Overlay.jsx  alerts + dealing on every screen
import './missions.css'

import MissionsScreen from './Screen.jsx'

export default MissionsScreen
export { Overlay } from './Overlay.jsx'
export { tile } from './tile.js'
