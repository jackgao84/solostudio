/**
 * The grown-ups' home (tidied in version 1.9): the song she is working on, how far its setup has got
 * and the one button to carry on, or a new song; then the menu in three groups (this song, her
 * practice, this iPad); then Test YouTube (version 1.3: it says whether the iPad is offline, YouTube
 * is blocked, or it works), storage, the version line and updates.
 */
import { go, save, today, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { applyUpdateIfSafe, onUpdateReady } from '../../app/sw-register'
import { versionLine } from '../../app/version'
import { mediaIdsIn } from '../../storage/backup'
import { media } from '../../storage/media'
import { DEFAULT_REFS } from '../../content/references'
import { youTubePlayer, type YouTubePlayer } from '../../media/youtube'
import { YOUTUBE_TEST_WORDS, youTubeTestResult, type YouTubeTest } from '../../model/video-problems'
import { currentProject, projects } from '../../model/song-setup'
import { button, toggle } from '../../ui/components'
import { h } from '../../ui/dom'
import { songTitle } from '../kid/songs'
import { routineIn, usesVoice } from '../../model/routine-type'
import { grownScreen } from './common'
import { micTest } from './mic-test'
import { projectWords, setupDots } from './project'
import { setupButtonLabel } from './setup'

/** The menu, by what each page is about. */
const MENU: readonly { title: string; items: readonly (readonly [string, string])[] }[] = [
  {
    title: 'This song',
    items: [
      ['Songs', '/grownups/songs'],
      ['Videos', '/grownups/refs'],
      ['Her track', '/grownups/track'],
      ['Sections', '/grownups/sections'],
      ['Tempo and counts', '/grownups/tempo'],
      ['Tunes for singing', '/grownups/tunes'],
    ],
  },
  {
    title: 'Her practice',
    items: [
      ['Show and plan', '/grownups/plan'],
      ['Her week', '/grownups/week'],
      ['Notes', '/grownups/notes'],
      ['Lessons and narration', '/grownups/lessons'],
      ['Showtime routine', '/grownups/showtime'],
      ['Try the Show day page', '/showday'],
    ],
  },
  {
    title: 'This iPad',
    items: [
      ['Children', '/grownups/children'],
      ['Backup', '/grownups/backup'],
      ['Links', '/grownups/links'],
    ],
  },
]

export const grownupsHome: Screen = (root) => {
  const d = save()
  const project = currentProject(d, today())
  const n = projects(d, today()).findIndex((p) => p.current) + 1
  const el = grownScreen(
    root,
    'grownups',
    'Grown-ups',
    null,
    h(
      'section',
      { class: 'card stack project' },
      h('h2', null, songTitle(project.name, n)),
      setupDots(project),
      h('p', null, projectWords(project)),
      d.setup.complete ? null : h('p', { class: 'note' }, 'She can already use the practice room without any of this. Setting up a song adds her lessons and her plan.'),
      h(
        'div',
        { class: 'row' },
        button(setupButtonLabel(), () => go('/grownups/setup'), { variant: 'primary', class: 'btn--big setup-go' }),
        button([h('span', { 'aria-hidden': 'true' }, '+'), 'New song'], () => go('/grownups/new-song'), { class: 'btn--big', label: 'New song' }),
      ),
    ),
  )
  const missing = h('p', { class: 'media-missing', hidden: true })
  el.append(missing)

  // Test YouTube: offline, blocked, or working (with the mirrored follow-along as the test video).
  const testBox = h('div', { class: 'yt-test-box' })
  const result = h('p', { class: 'yt-test-result', role: 'status', hidden: true })
  let testPlayer: YouTubePlayer | null = null
  const runTest = () => {
    testPlayer?.destroy()
    testPlayer = null
    testBox.replaceChildren()
    result.hidden = false
    result.removeAttribute('data-result')
    result.textContent = 'Testing YouTube…'
    const show = (r: YouTubeTest) => {
      result.setAttribute('data-result', r)
      result.textContent = YOUTUBE_TEST_WORDS[r]
    }
    if (!navigator.onLine) return show('offline')
    const id = save().refs.find((r) => r.role === 'mirrored' && r.kind === 'youtube' && r.youtubeId)?.youtubeId ?? DEFAULT_REFS.find((r) => r.role === 'mirrored')!.youtubeId
    let settled = false
    const p = youTubePlayer(testBox, id, {
      onError: (kind) => {
        if (settled) return
        settled = true
        show(youTubeTestResult(kind))
      },
    })
    testPlayer = p
    // YouTube can say a video won't play inside apps just after its player is ready: give it a moment.
    p.ready.then(
      () =>
        window.setTimeout(() => {
          if (settled || testPlayer !== p) return
          settled = true
          show(youTubeTestResult('ready'))
        }, 2000),
      () => undefined,
    )
  }
  void (async () => {
    try {
      const db = await media()
      const lost: string[] = []
      for (const id of mediaIdsIn(save())) if (!(await db.has(id))) lost.push(id)
      if (lost.length) {
        const trackLost = !!d.track.mediaId && lost.includes(d.track.mediaId)
        const guideLost = !!d.guide.mediaId && lost.includes(d.guide.mediaId)
        const videosLost = d.refs.some((r) => !!r.mediaId && lost.includes(r.mediaId))
        missing.textContent = [
          trackLost ? 'Her track needs loading again on this iPad (Her track).' : '',
          guideLost ? 'The guide file needs loading again (Her track).' : '',
          videosLost ? 'Some local videos need adding again (Videos).' : '',
        ]
          .filter(Boolean)
          .join(' ')
        missing.hidden = false
      }
    } catch (err) {
      console.warn('[solostudio] media check failed', err)
    }
  })()

  // Version 1.16: singing, when the routine uses her voice.
  const sings = usesVoice(routineIn(d))
  const mic = sings ? micTest() : null
  // Version 1.20: her voice is recorded by itself while she practises, unless a grown-up says no.
  mic?.el.append(
    toggle('Record her voice while she practises', d.settings.practiceVoice !== false, (on) =>
      update((x) => {
        if (on) delete x.settings.practiceVoice
        else x.settings.practiceVoice = false
      }),
    ),
    h('p', { class: 'note' }, 'On the steps where she raps or sings by herself. She can hear it when she pauses. Only what she saves is kept, on this iPad. It doesn’t listen when Bluetooth headphones are on: their microphone would make her music sound like a phone call.'),
  )
  const shown = (path: string) => sings || path !== '/grownups/tunes'
  el.append(
    ...MENU.map((g) => h('section', { class: 'gu-group' }, h('h2', null, g.title), h('div', { class: 'gu-menu' }, ...g.items.filter(([, path]) => shown(path)).map(([label, path]) => button(label, () => go(path)))))),
    h(
      'section',
      { class: 'card yt-test' },
      h('div', { class: 'yt-test__head' }, h('p', null, 'Videos not playing for her?'), button('Test YouTube', () => runTest())),
      result,
      testBox,
    ),
    ...(mic ? [mic.el] : []),
  )

  const storage = h('p', { class: 'storage-status note' }, d.setup.persisted ? 'Storage: the iPad has agreed to keep this app’s data.' : 'Storage: Safari may clear data if the iPad runs short of space. Export a backup now and then.')
  const updateSlot = h('div', { class: 'row', hidden: true })
  const stop = onUpdateReady(() => {
    updateSlot.hidden = false
    updateSlot.replaceChildren(h('span', null, 'A new version is ready.'), button('Restart now', () => applyUpdateIfSafe()))
  })
  el.append(
    h('section', { class: 'card' }, storage, updateSlot, h('p', { class: 'version-line' }, versionLine())),
    h('div', { class: 'row' }, button('Back to practice', () => go(save().setup.complete ? '/today' : '/welcome'), { variant: 'primary' })),
  )
  return () => {
    stop()
    mic?.stop()
    testPlayer?.destroy()
  }
}
