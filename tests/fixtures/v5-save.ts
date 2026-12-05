/**
 * A save exactly as version 1.4 of the app wrote it (schema version 5): the 1.3 save plus the two
 * karaoke videos after her videos, and a guide a grown-up loaded and confirmed. Placeholders only.
 * Used by the 1.5 migration checks (unit and WebKit).
 */
import { DEFAULT_REFS } from '../../src/content/references'
import { v4Save } from './v4-save'

export function v5Save(opts: { showDate?: string; startDate?: string; trackMediaId?: string | null } = {}): Record<string, unknown> {
  const v4 = v4Save({ showDate: opts.showDate, startDate: opts.startDate, trackMediaId: opts.trackMediaId })
  const added = DEFAULT_REFS.filter((r) => r.id === 'ref-voiceGuide' || r.id === 'ref-karaoke').map((r) => ({ ...r }))
  return {
    ...v4,
    schemaVersion: 5,
    refs: [...(v4.refs as unknown[]), ...added],
    guide: {
      mediaId: 'media-guide-0001',
      fileName: 'guide.m4a',
      duration: 182.4,
      kind: 'mix',
      guess: 'mix',
      offset: 0.12,
      mixId: 'media-mix-0001',
      forTrack: opts.trackMediaId === undefined ? 'media-track-1' : opts.trackMediaId,
      singer: 'The singer',
    },
  }
}
