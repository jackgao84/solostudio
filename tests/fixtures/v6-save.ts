/**
 * A version-6 (1.5) save, as an iPad on 1.5 would have it: the version-5 save plus the days that
 * dropped out of the practice log. Placeholder text only, like every fixture.
 */
import { v5Save } from './v5-save'

export function v6Save(opts: { showDate?: string; startDate?: string; trackMediaId?: string | null } = {}): Record<string, unknown> {
  return {
    ...v5Save(opts),
    schemaVersion: 6,
    practisedDays: ['2031-01-05', '2031-01-06'],
  }
}
