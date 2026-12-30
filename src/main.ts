/**
 * Boot: styles → profiles and the current child's store → service worker → router → debug hook → (once set up) ask the browser to
 * keep storage. Saves are written when the app is hidden or closed.
 */
import './styles/base.css'
import './styles/screens.css'
import { Router, type Screen } from './app/router'
import { registerServiceWorker } from './app/sw-register'
import { installDebugHook } from './app/debug'
import { KEYS } from './storage/keys'
import { MemoryStorage, store as currentStore, type StorageLike } from './storage/store'
import { reloadProfiles, startProfiles } from './app/profiles'
import { welcomeScreen } from './screens/kid/welcome'
import { todayScreen } from './screens/kid/today'
import { blockScreen } from './screens/kid/block'
import { practiceScreen } from './screens/kid/practice'
import { sectionScreen, sectionsScreen } from './screens/kid/sections'
import { quizScreen } from './screens/kid/quiz'
import { showtimeScreen } from './screens/kid/showtime'
import { drillScreen } from './screens/kid/drill'
import { unlockEffects } from './audio/sfx'
import { preloadCues, unlockSpeech } from './audio/voice'
import { startActivityLog } from './app/activity'
import { weekScreen } from './screens/grownups/week'
import { notesScreen } from './screens/grownups/notes'
import { soundsScreen } from './screens/kid/sounds'
import { singCopyScreen, singOldScreen, singPartScreen, singScreen } from './screens/kid/sing'
import { singBackScreen } from './screens/kid/sing-back'
import { singListenScreen } from './screens/kid/sing-listen'
import { singSongScreen } from './screens/kid/sing-song'
import { tourScreen } from './screens/kid/tour'
import { myStageScreen } from './screens/kid/mystage'
import { applyTheme } from './ui/theme'
import { recordScreen } from './screens/kid/record'
import { clipsScreen } from './screens/kid/clips'
import { compareScreen } from './screens/kid/compare'
import { lessonScreen, lessonsScreen } from './screens/kid/lessons'
import { moveScreen, movesScreen } from './screens/kid/moves'
import { grownupsHome } from './screens/grownups/home'
import { askPersistenceOnce, planScreen } from './screens/grownups/plan'
import { nextShowScreen } from './screens/grownups/new-show'
import { trackScreen } from './screens/grownups/track'
import { refsScreen, tapsScreen } from './screens/grownups/refs'
import { sectionEditor, sectionsAdmin } from './screens/grownups/sections'
import { tempoScreen } from './screens/grownups/tempo'
import { tunesScreen } from './screens/grownups/tunes'
import { backupScreen } from './screens/grownups/backup'
import { linksScreen } from './screens/grownups/links'
import { showtimeSettingsScreen } from './screens/grownups/showtime'
import { lessonsAdmin } from './screens/grownups/lessons'
import { setupWizard } from './screens/grownups/setup'
import { learnScreen } from './screens/kid/learn'
import { roomScreen } from './screens/kid/room'
import { showDayScreen, showDayStepScreen } from './screens/kid/showday'
import { KID_COPY } from './content/kid'
import { whoScreen } from './screens/kid/who'
import { songsScreen } from './screens/kid/songs'
import { childrenScreen } from './screens/grownups/children'
import { songsAdmin } from './screens/grownups/songs'
import { newSongScreen } from './screens/grownups/new-song'

function pickStorage(): StorageLike {
  try {
    if (window.localStorage) return window.localStorage
  } catch (err) {
    console.warn('[solostudio] localStorage unavailable; nothing will be kept', err)
  }
  return new MemoryStorage()
}

// Version 1.6: the list of children is read (made the first time) and the current child's save opened.
const store = startProfiles(pickStorage())
applyTheme(store.data.stage.theme)

window.addEventListener('pagehide', () => currentStore().flush())
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') currentStore().flush()
})
// Another tab of the app saved: take its copy so this one never writes stale data over it.
window.addEventListener('storage', (e) => {
  if (e.key === currentStore().keys.save && e.newValue) currentStore().reloadFromStorage()
  if (e.key === KEYS.profiles && e.newValue) reloadProfiles()
})

registerServiceWorker()

// iPadOS lets a page speak and play sounds only after a tap: her first tap wakes both (silently).
const unlock = () => {
  unlockSpeech()
  unlockEffects()
  preloadCues(KID_COPY.cues.getToSpot, KID_COPY.cues.again)
  document.removeEventListener('pointerdown', unlock, true)
}
document.addEventListener('pointerdown', unlock, true)
startActivityLog()

const routes: [string, Screen][] = [
  ['/who', whoScreen],
  ['/songs', songsScreen],
  ['/welcome', welcomeScreen],
  ['/today', todayScreen],
  ['/block/:id', blockScreen],
  ['/practice/:section/:step', practiceScreen],
  ['/sections', sectionsScreen],
  ['/section/:id', sectionScreen],
  ['/quiz/:id/:kind', quizScreen],
  ['/showtime', showtimeScreen],
  ['/drill/:kind', drillScreen],
  ['/record/:target', recordScreen],
  ['/clips', clipsScreen],
  ['/compare/:clip', compareScreen],
  ['/sing', singScreen],
  ['/sing/copy', singCopyScreen],
  // Version 1.20: one page to sing and record on, and one to hear the singer.
  ['/sing/song', singSongScreen],
  ['/sing/listen', singListenScreen],
  ['/sing/back/:id', singBackScreen],
  ['/sing/:section', singPartScreen],
  ['/sing/:section/record', singSongScreen],
  // The steps of 1.18, from before: they lead to the one page.
  ['/sing/:section/along', singOldScreen],
  ['/sing/:section/loops', singOldScreen],
  ['/sing/:section/loop/:id', singOldScreen],
  ['/sounds', soundsScreen],
  ['/tour', tourScreen],
  ['/my-stage', myStageScreen],
  ['/lessons', lessonsScreen],
  ['/lesson/:id', lessonScreen],
  ['/moves', movesScreen],
  ['/move/:id', moveScreen],
  ['/learn/:section/:ladder', learnScreen],
  ['/room', roomScreen],
  ['/showday', showDayScreen],
  ['/showday/:step', showDayStepScreen],
  ['/grownups', grownupsHome],
  ['/grownups/plan', planScreen],
  ['/grownups/next-show', nextShowScreen],
  ['/grownups/track', trackScreen],
  ['/grownups/refs', refsScreen],
  ['/grownups/taps/:ref', tapsScreen],
  ['/grownups/sections', sectionsAdmin],
  ['/grownups/section/:id', sectionEditor],
  ['/grownups/tempo', tempoScreen],
  ['/grownups/tunes', tunesScreen],
  ['/grownups/backup', backupScreen],
  ['/grownups/links', linksScreen],
  ['/grownups/showtime', showtimeSettingsScreen],
  ['/grownups/week', weekScreen],
  ['/grownups/notes', notesScreen],
  ['/grownups/lessons', lessonsAdmin],
  ['/grownups/setup', setupWizard],
  ['/grownups/children', childrenScreen],
  ['/grownups/songs', songsAdmin],
  ['/grownups/new-song', newSongScreen],
]

const app = document.getElementById('app')
if (app) new Router(app, routes).start()

installDebugHook()

if (currentStore().data.setup.complete) void askPersistenceOnce()
