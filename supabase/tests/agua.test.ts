// Lembrete de água na pausa: a chave na ficha, os recados de amigo e o "Bebi" que avisa quem
// mandou (migration 20261207120000_lembrete_de_agua.sql).
import { readFileSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { as, createDb, createUser, rpc } from './db.ts'

let db: PGlite
beforeAll(async () => {
  db = await createDb()
}, 60_000)

let counter = 0
async function person() {
  counter += 1
  const username = `agua_${counter}_${Math.floor(Math.random() * 1e6)}`
  const id = await createUser(db, { username })
  return { id, username }
}

async function rows<T>(user: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return as(db, user, async (tx) => (await tx.query<T>(sql, params)).rows)
}

async function befriend(a: { id: string; username: string }, b: { id: string }) {
  await rpc(db, b.id, 'send_friend_request', { p_username: a.username })
  await rpc(db, a.id, 'respond_friend_request', { p_user: b.id, p_accept: true })
}

describe('chave na ficha', () => {
  it('começa desligada e a pessoa liga no próprio perfil', async () => {
    const a = await person()
    const [before] = await rows<{ water_reminder: boolean }>(a.id, 'select water_reminder from profiles where id = $1', [a.id])
    expect(before.water_reminder).toBe(false)
    await as(db, a.id, (tx) => tx.query('update profiles set water_reminder = true where id = $1', [a.id]))
    const [after] = await rows<{ water_reminder: boolean }>(a.id, 'select water_reminder from profiles where id = $1', [a.id])
    expect(after.water_reminder).toBe(true)
  })
})

describe('recado de água', () => {
  it('amigo deixa, troca e tira; quem recebe vê com o nome de quem mandou', async () => {
    const [a, b] = [await person(), await person()]
    await befriend(a, b)

    await rpc(db, a.id, 'set_water_note', { p_to: b.id, p_note: '  vai beber água, malovi ' })
    expect(await rows(b.id, 'select from_id, from_username, note from my_water_notes()')).toEqual([
      { from_id: a.id, from_username: a.username, note: 'vai beber água, malovi' },
    ])

    await rpc(db, a.id, 'set_water_note', { p_to: b.id, p_note: 'água!' })
    expect(await rows(b.id, 'select note from my_water_notes()')).toEqual([{ note: 'água!' }])

    await rpc(db, a.id, 'set_water_note', { p_to: b.id, p_note: '   ' })
    expect(await rows(b.id, 'select * from my_water_notes()')).toEqual([])
  })

  it('só entre amigos, até 80 letras, e ninguém escreve direto na tabela', async () => {
    const [a, b, c] = [await person(), await person(), await person()]
    await befriend(a, b)
    await expect(rpc(db, c.id, 'set_water_note', { p_to: b.id, p_note: 'oi' })).rejects.toMatchObject({ code: 'SP007' })
    await expect(rpc(db, a.id, 'set_water_note', { p_to: a.id, p_note: 'oi' })).rejects.toMatchObject({ code: 'SP007' })
    await expect(rpc(db, a.id, 'set_water_note', { p_to: b.id, p_note: 'x'.repeat(81) })).rejects.toMatchObject({ code: 'SP005' })
    await expect(
      as(db, a.id, (tx) => tx.query('insert into water_notes (from_id, to_id, note) values ($1, $2, $3)', [a.id, b.id, 'oi'])),
    ).rejects.toThrow(/permission denied/)
  })

  it('quem recebeu apaga; quem está de fora não lê', async () => {
    const [a, b, c] = [await person(), await person(), await person()]
    await befriend(a, b)
    await rpc(db, a.id, 'set_water_note', { p_to: b.id, p_note: 'água' })
    expect(await rows(c.id, 'select * from water_notes')).toEqual([])
    expect(await rows(a.id, 'select note from water_notes where to_id = $1', [b.id])).toEqual([{ note: 'água' }])

    await rpc(db, b.id, 'dismiss_water_note', { p_from: a.id })
    expect(await rows(b.id, 'select * from my_water_notes()')).toEqual([])
    expect(await rows(a.id, 'select * from water_notes')).toEqual([])
  })

  it('amizade desfeita: o recado some das pausas', async () => {
    const [a, b] = [await person(), await person()]
    await befriend(a, b)
    await rpc(db, a.id, 'set_water_note', { p_to: b.id, p_note: 'água' })
    await rpc(db, b.id, 'remove_friend', { p_user: a.id })
    expect(await rows(b.id, 'select * from my_water_notes()')).toEqual([])
    expect(await rpc(db, b.id, 'drank_water', { p_from: a.id })).toBe(false)
  })
})

describe('bebi', () => {
  it('avisa quem mandou o recado, no máximo 1 vez a cada 10 min', async () => {
    const [a, b] = [await person(), await person()]
    await befriend(a, b)
    await rpc(db, a.id, 'set_water_note', { p_to: b.id, p_note: 'água' })

    expect(await rpc(db, b.id, 'drank_water', { p_from: a.id })).toBe(true)
    expect(await rpc(db, b.id, 'drank_water', { p_from: a.id })).toBe(false)
    expect(await rows(a.id, 'select from_username, kind, amount from unseen_gifts()')).toEqual([
      { from_username: b.username, kind: 'drink', amount: 1 },
    ])

    // passou o intervalo: avisa de novo
    await db.query(`update gifts set created_at = now() - interval '11 minutes' where from_id = $1 and kind = 'drink'`, [b.id])
    expect(await rpc(db, b.id, 'drank_water', { p_from: a.id })).toBe(true)
  })

  it('sem recado de quem foi indicado, não avisa ninguém', async () => {
    const [a, b] = [await person(), await person()]
    await befriend(a, b)
    expect(await rpc(db, b.id, 'drank_water', { p_from: a.id })).toBe(false)
    expect(await rows(a.id, 'select * from unseen_gifts()')).toEqual([])
  })

  it('não mexe em planta, sessão nem regada', async () => {
    const [a, b] = [await person(), await person()]
    await befriend(a, b)
    await rpc(db, a.id, 'set_water_note', { p_to: b.id, p_note: 'água' })
    await rpc(db, b.id, 'drank_water', { p_from: a.id })
    const { rows: gifts } = await db.query<{ garden_id: string | null }>(`select garden_id from gifts where kind = 'drink' and from_id = $1`, [b.id])
    expect(gifts.every((g) => g.garden_id === null)).toBe(true)
  })
})

describe('rodar de novo', () => {
  it('a migration roda outra vez sem erro', async () => {
    const sql = readFileSync(new URL('../migrations/20261207120000_lembrete_de_agua.sql', import.meta.url), 'utf8')
    await expect(db.exec(sql)).resolves.toBeDefined()
  })
})
