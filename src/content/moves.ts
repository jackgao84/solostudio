/**
 * Moves (version 1.9): skills that belong to no song, four each of isolations, robot, waves and
 * shapes, and steps. Short enough to read between goes: what it is, a few steps, one thing to try.
 * The steps follow the video beside them, which a grown-up can swap. No song or artist is named.
 * tests/unit/moves.test.ts checks their length and what they cover.
 */
import type { LessonVideo, MoveId, SaveData } from '../storage/schema'
import { TEACHERS_FIRST } from './lessons'

export type MoveGroupId = 'isolations' | 'robot' | 'waves' | 'steps'

export const MOVE_GROUPS: readonly { id: MoveGroupId; title: string; about: string }[] = [
  { id: 'isolations', title: 'Isolations', about: 'Move one part of you while the rest stays still.' },
  { id: 'robot', title: 'Robot and popping', about: 'Freezes, tiny stops and quick squeezes.' },
  { id: 'waves', title: 'Waves and shapes', about: 'Smooth ripples and sharp corners.' },
  { id: 'steps', title: 'Grooves and steps', about: 'Find the beat, then move your feet to it.' },
]

export interface Move {
  id: MoveId
  group: MoveGroupId
  title: string
  what: string
  steps: string[]
  tryIt: string
  teachersFirst: string
  video: LessonVideo
}

const move = (group: MoveGroupId, id: MoveId, title: string, what: string, steps: string[], tryIt: string, youtubeId: string, start: number): Move => ({ id, group, title, what, steps, tryIt: `Try it: ${tryIt}`, teachersFirst: TEACHERS_FIRST, video: { youtubeId, start } })

export const MOVES: readonly Move[] = [
  move(
    'isolations',
    'head',
    'Head',
    'Your head moves. Your shoulders stay still.',
    ['Stand tall, with your knees over your toes.', 'Look to one side, then the other. Go slowly and gently.', 'Look down, then up.', 'Now do it to a rhythm: one, two, one-two-three.'],
    'put your hands on your shoulders. Can you feel them staying still?',
    'v0Um2xFPiI8',
    37,
  ),
  move(
    'isolations',
    'shoulders',
    'Shoulders',
    'Your shoulders move. Your ribs stay still.',
    ['Lift one shoulder up to your ear. Hold it there.', 'Let it go, and lift the other one.', 'Swap from side to side: one, two, one-two-three.', 'Look in a mirror. Only your shoulders should be moving.'],
    'do it for one whole 8-count, with a smile.',
    'v0Um2xFPiI8',
    90,
  ),
  move(
    'isolations',
    'chest',
    'Chest',
    'Your ribs move. Your hips stay still.',
    ['Stand tall, with your tummy pulled in.', 'Put your hands on your hips, so you can feel them staying still.', 'Slide your ribs to one side, back to the middle, then to the other side.', 'Start small. It feels strange at first, and that’s normal.'],
    'one slide on each count, for an 8-count.',
    'v0Um2xFPiI8',
    166,
  ),
  move(
    'isolations',
    'hips',
    'Hips',
    'Your hips move. Your chest stays tall and still.',
    ['Bend your knees, and keep them over your toes.', 'Move your hips to the front, the side, the back, then the other side. That’s a box.', 'Keep your knees bent the whole time. It’s much easier that way.', 'Smooth out the corners, and your box turns into a circle.'],
    'make four boxes one way, then four the other way.',
    'v0Um2xFPiI8',
    211,
  ),
  move(
    'robot',
    'dime-stops',
    'Dime stops',
    'Move, then freeze all at once. That freeze is called a dime stop.',
    ['Lift one arm. Freeze.', 'Lift the other arm to match it. Freeze.', 'Move your arms to a new corner, and freeze again.', 'Take your time. Hold every freeze before you move on.'],
    'brush your teeth like a robot. Freeze after every move.',
    'bttzPo4BPkw',
    12,
  ),
  move(
    'robot',
    'robot',
    'The robot',
    'Put your freezes together, and you’re a robot.',
    ['Stand with your feet under your shoulders. Lock your arms and legs.', 'Twist one wrist, as if you’re holding a teacup. Freeze.', 'Bring that arm up. Freeze.', 'Do the same with your other arm: wrist, arm, wrist, arm.', 'Only one thing moves at a time. Everything else stays still.'],
    'do one move on each count, for an 8-count.',
    'EfkgoZbVL98',
    102,
  ),
  move(
    'robot',
    'ticking',
    'Ticking',
    'Lots of tiny stops in a row, like the hand of a clock.',
    ['Raise your hand, as if you’re in class. That’s the smooth way.', 'Now do it like a clock: tick, tock, tick, tock. Stop on every one.', 'Keep every tick the same size.', 'Add your other hand near the end.'],
    'make your hand go all the way up in eight ticks.',
    '8DlK9HMQM7U',
    30,
  ),
  move(
    'robot',
    'popping',
    'Popping your arms',
    'A quick squeeze of your muscles, right on the beat.',
    ['Hold your arms out in front of you.', 'Squeeze your arm muscles for eight counts. Then let go.', 'Squeeze for four counts, then for two. Let go each time.', 'Now one quick squeeze on each beat. That’s a pop.', 'Letting go matters as much as the squeeze.'],
    'say it as you do it: pop, relax, pop, relax.',
    'YozvuvQvYcU',
    23,
  ),
  move(
    'waves',
    'arm-wave',
    'Arm wave',
    'A ripple that rolls from one hand to the other.',
    ['Stretch your arms out to the sides.', 'Go one joint at a time: fingers, elbow, shoulder, then your chest.', 'Carry on down the other side: shoulder, elbow, fingers.', 'Then send it back the other way.', 'When you know the parts, let them roll into each other.'],
    'make it last a whole 8-count, as slowly as you can.',
    'oZ9FWBwkENc',
    20,
  ),
  move(
    'waves',
    'body-wave',
    'Body wave',
    'A ripple that rolls down your whole body, and back up.',
    ['Stand side on to a mirror, with your feet apart and flat on the floor.', 'Lift your chin. Then lift your chest.', 'Push your tummy forward. Then sit your hips back.', 'Come back up the same way: hips, tummy, chest, head.'],
    'two counts for each part. Then one count each.',
    '8BRogKK6q-c',
    28,
  ),
  move(
    'waves',
    'chest-pop',
    'Chest pop',
    'Your chest jumps up and forward, then drops back.',
    ['Bend your knees a little. Keep your shoulders down and still.', 'Pull down the muscles in your back. Your chest lifts by itself.', 'Let it drop back.', 'Do it slowly. Then turn side on to a mirror and watch it.'],
    'one pop on every second count. Then one on every count.',
    'swW7b0mtZUc',
    21,
  ),
  move(
    'waves',
    'tutting',
    'Tutting',
    'Straight lines and square corners, made with your arms and hands.',
    ['Stretch your wrists first.', 'Make a box with your arms. Every corner is square.', 'Flip your box over, and to the side.', 'Bend your wrists so your hands are flat, and make a new shape.'],
    'make four shapes, one on each count. Then do them again.',
    'BoNaASFrvUM',
    23,
  ),
  move(
    'steps',
    'bounce-and-rock',
    'Bounce and rock',
    'The groove under nearly every hip hop dance.',
    ['Bounce: bend your knees, and go down on every beat.', 'Now bounce up on every beat instead.', 'Rock: lean your chest back, then forward, on the beat.', 'Stay loose, and don’t think about it too much.'],
    'put on any song and bounce for one whole minute.',
    'D7ucUvSHwLA',
    11,
  ),
  move(
    'steps',
    'running-man',
    'Running man',
    'It looks like running, but you stay on one spot.',
    ['Hop on one foot, and lift your other knee.', 'Drop that foot down in front. Slide your back foot away at the same time.', 'Hop your feet back together, and lift the other knee.', 'Keep swapping. When your feet know it, add your arms, like walking.'],
    'say it out loud: up, drop, up, drop.',
    'iHnoKwWj0Ps',
    8,
  ),
  move(
    'steps',
    'heel-toe',
    'Heel toe',
    'One foot on its heel, one on its toes, and swap.',
    ['Put your front foot on its heel, and your back foot on its toes.', 'Turn your body to the other side.', 'Jump, and swap your feet: the heel goes to the toes, the toes go to the heel.', 'Turn, jump, turn, jump. Bend your knees to make it easier.'],
    'four slow ones. Then four a bit faster.',
    'rOV-g2jMHxs',
    20,
  ),
  move(
    'steps',
    'moonwalk',
    'Moonwalk',
    'You look like you’re walking forward, but you slide back.',
    ['Find a clear, smooth floor. Stand side on to a mirror.', 'Go up on the toes of one foot. Keep the other foot flat.', 'Push down on your toes, and slide the flat foot straight back.', 'Swap: heel down on one side, heel up on the other. Do both at once.', 'Slide the flat foot again, and keep going.'],
    'slide, stop, swap, stop. Take out the stops when you’re ready.',
    'QGm6v9-1ZBU',
    35,
  ),
]

/** The video a move plays: a grown-up's swap if there is one, else the move's own. */
export function moveVideo(id: MoveId, d: Pick<SaveData, 'lessons'>): LessonVideo {
  return d.lessons.moves?.videos[id] ?? MOVES.find((m) => m.id === id)!.video
}
