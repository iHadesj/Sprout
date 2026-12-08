import { describe, expect, it } from 'vitest'
import { sentence } from './sentence'
import type { Line } from './useReceivedGifts'

const line = (extra: Partial<Line>): Line => ({
  from: '@nanda',
  water: false,
  watered: [],
  hearts: 0,
  flowers: [],
  claps: [],
  seed: false,
  drank: 0,
  ...extra,
})

describe('sentence', () => {
  it('"Bebi" no recado de água', () => {
    expect(sentence(line({ drank: 1 }))).toBe('@nanda bebeu água')
    expect(sentence(line({ drank: 3 }))).toBe('@nanda bebeu água 3 vezes')
  })

  it('junto com os outros carinhos', () => {
    expect(sentence(line({ hearts: 2, drank: 1 }))).toBe('@nanda mandou 2 corações e bebeu água')
  })
})
