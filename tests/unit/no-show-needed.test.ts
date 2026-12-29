/**
 * No show needed (version 1.17.1): a song is all set once it has its music, her lines and where each
 * section starts. A show date is never something left to do; when there is one coming, it is counted as done.
 */
import { describe, expect, it } from 'vitest'
import { applySongText, parseSongText } from '../../src/model/setup'
import { currentProject, startSong, stepsLeft, stepsShown } from '../../src/model/song-setup'
import { defaultSave, type SaveData } from '../../src/storage/schema'
import { lyricLine } from '../fixtures/placeholders'

const TODAY = '2031-03-03'
const NOW = new Date('2031-03-03T10:00:00Z')

function song(show: SaveData['show'] = null): SaveData {
  const d = defaultSave()
  startSong(d, 'Second song', {}, NOW)
  d.show = show
  return d
}
function finish(d: SaveData): SaveData {
  d.track.mediaId = 'track-1'
  d.sections = applySongText(d, parseSongText(`[Verse 1]\n${lyricLine(1, 'Verse 1')}`).sections, NOW)
  d.sections[0].track = { start: 2, end: 9 }
  return d
}
const left = (d: SaveData) => stepsLeft(currentProject(d, TODAY))
const shown = (d: SaveData) => stepsShown(currentProject(d, TODAY))

describe('a song without a show', () => {
  it('has three things to do, and none once they are done', () => {
    const d = song()
    expect(left(d)).toEqual(['track', 'lines', 'starts'])
    expect(left(finish(d))).toEqual([])
    expect(currentProject(d, TODAY).ready).toBe(true)
  })

  it('counts the same with a show that has been', () => {
    expect(left(finish(song({ name: 'Showcase', date: '2031-03-02' })))).toEqual([])
  })

  it('still counts the one tap that lines the words up', () => {
    const d = finish(song())
    d.wizard.lineUp = true
    expect(left(d)).toEqual(['starts'])
  })

  it('shows a dot for the date only when a show is coming', () => {
    expect(shown(song())).toEqual(['song', 'videos', 'track', 'lines', 'starts'])
    expect(shown(song({ name: 'Showcase', date: '2031-03-02' }))).not.toContain('date')
    expect(shown(song({ name: 'Showcase', date: TODAY }))).toEqual(['song', 'videos', 'track', 'lines', 'starts', 'date'])
  })
})
