/**
 * Her moves (version 1.9): which ones she has ticked, and a grown-up's own videos for them. Both are
 * kept with her lessons, and only once there is something to keep (see LessonState.moves).
 */
import type { MoveId, MoveState, SaveData } from '../storage/schema'

export function isMoveDone(d: Pick<SaveData, 'lessons'>, id: MoveId): boolean {
  return !!d.lessons.moves?.done.includes(id)
}

/** The part of a save draft her moves live in, made when it is first needed. */
export function movesOf(d: SaveData): MoveState {
  return (d.lessons.moves ??= { done: [], videos: {} })
}

export function tickMove(d: SaveData, id: MoveId, on: boolean): void {
  const m = movesOf(d)
  m.done = m.done.filter((x) => x !== id)
  if (on) m.done.push(id)
}
