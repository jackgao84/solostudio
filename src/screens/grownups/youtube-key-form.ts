/**
 * The grown-ups' own YouTube key, asked for once per iPad (version 1.8), and YouTube's refusals said
 * plainly. Shared by New song and the search for one video (version 1.11).
 */
import { looksLikeKey, SONGS_PER_DAY, type FindError } from '../../model/find-videos'
import { writeYouTubeKey } from '../../storage/youtube-key'
import { button } from '../../ui/components'
import { h, type Child } from '../../ui/dom'
import { field } from './common'

export const FIND_ERRORS: Record<FindError, string> = {
  'no-key': 'Save a YouTube key first.',
  'bad-key': 'YouTube didn’t accept the key. Check it was copied whole, and that it isn’t limited to other websites.',
  'not-enabled': 'The key works, but YouTube Data API v3 isn’t switched on for it yet. Switch it on in Google Cloud, wait a few minutes, then try again.',
  quota: `Today’s searches are used up (about ${SONGS_PER_DAY} songs a day). They start again tomorrow.`,
  offline: 'The iPad seems to be offline. Connect to the internet and try again.',
  other: 'YouTube didn’t answer the search. Try again in a moment.',
}

export const oops = (text: string) => h('p', { class: 'import-error' }, text)

export function keyForm(opts: { save: string; saved: () => void; status: HTMLElement; also?: Child }): Child[] {
  const key = h('input', { name: 'youtube-key', type: 'text', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' })
  return [
    h('h2', null, 'One time only: your YouTube key'),
    h('p', null, 'YouTube asks every app for a key before it can search. Yours is free, and stays on this iPad.'),
    field('YouTube key', key),
    h(
      'div',
      { class: 'row' },
      button(opts.save, () => {
        if (!looksLikeKey(key.value)) return opts.status.replaceChildren(oops('That doesn’t look like a YouTube key: it starts with AIza and is 39 characters long.'))
        writeYouTubeKey(key.value)
        opts.saved()
      }, { variant: 'primary' }),
      opts.also ?? null,
    ),
    opts.status,
    h(
      'details',
      { class: 'more' },
      h('summary', null, 'How to get a key (free, about 10 minutes)'),
      h(
        'ol',
        { class: 'key-steps' },
        h('li', null, 'On a computer, open console.cloud.google.com and sign in with your Google account.'),
        h('li', null, 'In the project picker at the top, choose New project, name it Solo Studio and create it.'),
        h('li', null, 'In APIs & Services, Library, search for YouTube Data API v3 and choose Enable.'),
        h('li', null, 'In APIs & Services, Credentials, choose Create credentials, API key, and copy it.'),
        h('li', null, 'On the key, choose Edit. Limit it to this app’s website and to YouTube Data API v3 (SETUP.md has the exact words), then save.'),
        h('li', null, 'Paste it above.'),
      ),
    ),
  ]
}
