import { describe, expect, it } from 'vitest'
import type { WaterNote } from '../../lib/api'
import { OWN_REMINDER_TEXT, pickReminder, reminderLine } from './reminder'

const note = (from_id: string, from_username: string | null, text: string): WaterNote => ({
  from_id,
  from_username,
  note: text,
  updated_at: '2026-12-07T12:00:00Z',
})

describe('pickReminder', () => {
  it('sem recado e com a chave desligada, nada', () => {
    expect(pickReminder([], false, 1)).toBeNull()
  })

  it('sem recado, a chave da ficha mostra o texto padrão', () => {
    expect(pickReminder([], true, 3)).toEqual({ from: null, text: OWN_REMINDER_TEXT })
  })

  it('recado de amigo vale mesmo com a chave desligada, e ganha da chave', () => {
    const notes = [note('edu', 'edu', 'vai beber água, malovi')]
    expect(pickReminder(notes, false, 1)).toEqual({ from: { id: 'edu', username: 'edu' }, text: 'vai beber água, malovi' })
    expect(pickReminder(notes, true, 2)?.from?.id).toBe('edu')
  })

  it('com mais de um recado, revezam a cada pausa', () => {
    const notes = [note('a', 'ana', 'água'), note('b', 'bia', 'bebe água')]
    expect([1, 2, 3, 4].map((n) => pickReminder(notes, false, n)?.from?.id)).toEqual(['a', 'b', 'a', 'b'])
  })

  it('número de pausa estranho (0) não quebra', () => {
    const notes = [note('a', 'ana', 'água'), note('b', 'bia', 'bebe água')]
    expect(pickReminder(notes, false, 0)?.from?.id).toBe('b')
  })
})

describe('reminderLine', () => {
  it('com quem mandou e sem nome de usuário', () => {
    expect(reminderLine({ from: { id: 'e', username: 'edu' }, text: 'água!' })).toBe('@edu: água!')
    expect(reminderLine({ from: { id: 'e', username: null }, text: 'água!' })).toBe('Um amigo: água!')
    expect(reminderLine({ from: null, text: OWN_REMINDER_TEXT })).toBe(OWN_REMINDER_TEXT)
  })
})
