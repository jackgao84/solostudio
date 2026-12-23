/**
 * Korean written the way it sounds (version 1.11). The examples are everyday words, written here as
 * code points: no Korean script is ever in the repo, and none of it is from a song.
 */
import { describe, expect, it } from 'vitest'
import { hasHangul, soundOut } from '../../src/model/romanize'

const word = (...codes: number[]) => String.fromCharCode(...codes)

describe('Korean the way it sounds', () => {
  it('says everyday words as they are usually written in English letters', () => {
    expect(soundOut(word(0xc548, 0xb155))).toBe('annyeong') // hello
    expect(soundOut(word(0xc0ac, 0xb791))).toBe('sarang') // love
    expect(soundOut(word(0xd55c, 0xad6d))).toBe('hanguk') // Korea
    expect(soundOut(word(0xae40, 0xce58))).toBe('gimchi')
  })

  it('joins sounds across syllables', () => {
    expect(soundOut(word(0xc74c, 0xc545))).toBe('eumak') // music: the m moves on
    expect(soundOut(word(0xad6d, 0xbb3c))).toBe('gungmul') // soup: k softens before m
    expect(soundOut(word(0xc2e0, 0xb77c))).toBe('silla') // n before r is a long l
  })

  it('leaves everything else as it is, and knows when there is any Korean', () => {
    expect(soundOut(`Hey ${word(0xc0ac, 0xb791)}, go!`)).toBe('Hey sarang, go!')
    expect(hasHangul('Hey, go!')).toBe(false)
    expect(hasHangul(word(0xc0ac))).toBe(true)
  })
})
