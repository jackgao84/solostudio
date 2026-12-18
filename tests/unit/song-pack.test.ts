/**
 * Song packs (version 1.7): a song's name and its YouTube videos as plain text. A name the app knows
 * fills that video, any other name adds one under it, and importing makes a new song with them.
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_REFS } from '../../src/content/references'
import { formatPack, importPack, missingRoles, packRefs, parsePack, roleFor, PACK_ROLES } from '../../src/model/song-pack'
import { pickSong } from '../../src/model/songs'
import { defaultSave } from '../../src/storage/schema'

const NOW = new Date('2031-03-03T09:00:00.000Z')
const A = 'AAAAAAAAAAA'
const B = 'BBBBBBBBBBB'
const C = 'CCCCCCCCCCC'

describe('reading a pack', () => {
  it('reads the song name and each video, by its own name or a short one', () => {
    const { pack, problems } = parsePack(
      ['Solo Studio song pack', 'Song: New Song', '', `Mirrored: https://www.youtube.com/watch?v=${A}`, `Karaoke (no voice): https://youtu.be/${B}`, `Tutorial: chorus and dance break, with counts: ${C}`].join('\n'),
    )
    expect(problems).toEqual([])
    expect(pack?.name).toBe('New Song')
    expect(pack?.videos).toEqual([
      { role: 'mirrored', name: 'Mirrored follow-along', youtubeId: A },
      { role: 'karaoke', name: 'Karaoke (no voice)', youtubeId: B },
      { role: 'tutorialParts', name: 'Tutorial: chorus and dance break, with counts', youtubeId: C },
    ])
  })

  it('knows every video the app starts with by its own name', () => {
    for (const role of PACK_ROLES) {
      const own = DEFAULT_REFS.find((r) => r.role === role)!.label
      expect(roleFor(own)).toBe(role)
    }
    expect(roleFor('Dance practice mirrored')).toBe('mirrored')
    expect(roleFor('Teacher’s favourite')).toBeNull()
  })

  it('adds a video under any other name', () => {
    const { pack } = parsePack(`Song: X\nChallenge cover: https://youtu.be/${A}`)
    expect(pack?.videos).toEqual([{ role: 'added', name: 'Challenge cover', youtubeId: A }])
  })

  it('says which lines need fixing: no link, a link that isn’t YouTube, a video named twice', () => {
    const { problems } = parsePack(['Song: X', 'Original', 'Original: https://vimeo.com/123', `Karaoke: ${A}`, `Karaoke: ${B}`].join('\n'))
    expect(problems.map((p) => [p.line, p.why])).toEqual([
      [2, 'no-link'],
      [3, 'not-youtube'],
      [5, 'twice'],
    ])
  })

  it('skips the header, blank lines and notes starting with #', () => {
    expect(parsePack('Solo Studio song pack\n\n# found 19 Dec\n')).toEqual({ pack: null, problems: [] })
  })

  it('writes a pack that reads back the same', () => {
    const pack = { name: 'Song B', videos: [{ role: 'karaoke' as const, name: 'Karaoke (no voice)', youtubeId: B }, { role: 'listen' as const, name: 'Listen and read', youtubeId: A }, { role: 'added' as const, name: 'Cover', youtubeId: C }] }
    const again = parsePack(formatPack(pack)).pack
    expect(again?.name).toBe('Song B')
    expect(again?.videos.map((v) => [v.role, v.youtubeId])).toEqual([
      ['listen', A],
      ['karaoke', B],
      ['added', C],
    ])
  })
})

describe('importing a pack', () => {
  it('makes a new song with the videos built like the app’s own, and leaves the current song alone', () => {
    const d = defaultSave(NOW)
    d.profile.songName = 'Song A'
    const before = JSON.stringify({ refs: d.refs, sections: d.sections, track: d.track })
    const { pack } = parsePack(`Song: Song B\nMirrored follow-along: ${A}\nMy cover: ${B}`)
    const song = importPack(d, pack!, pack!.name, NOW)

    expect(song.id).toBe('song-2')
    expect(song.name).toBe('Song B')
    expect(song.sections).toEqual([])
    const mirrored = DEFAULT_REFS.find((r) => r.role === 'mirrored')!
    expect(song.refs[0]).toEqual({ ...mirrored, youtubeId: A })
    expect(song.refs[0].alreadyMirrored).toBe(true)
    expect(song.refs[1]).toMatchObject({ role: 'added', label: 'My cover', youtubeId: B, kind: 'youtube' })
    expect(JSON.stringify({ refs: d.refs, sections: d.sections, track: d.track })).toBe(before)

    pickSong(d, song.id, NOW)
    expect(d.refs.map((r) => r.youtubeId)).toEqual([A, B])
    expect(d.profile.songName).toBe('Song B')
  })

  it('names the app’s videos a pack leaves out', () => {
    const { pack } = parsePack(`Song: X\nKaraoke: ${A}`)
    expect(missingRoles(pack!)).toEqual(PACK_ROLES.filter((r) => r !== 'karaoke'))
    expect(packRefs(pack!)).toHaveLength(1)
  })

  it('takes a name typed by a grown-up over the pack’s own', () => {
    const d = defaultSave(NOW)
    const { pack } = parsePack(`Song: Pack name\nKaraoke: ${A}`)
    expect(importPack(d, pack!, 'Typed name', NOW).name).toBe('Typed name')
  })
})
