// Carinho ao vivo: regar escolhe o jardim e rebrota a seca, bilhete na flor, corações trocados
// e focar juntos (migration 20261201120000_carinho_ao_vivo.sql).
import { readFileSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { as, createDb, createGarden, createUser, rpc } from './db.ts'

let db: PGlite
beforeAll(async () => {
  db = await createDb()
}, 60_000)

let counter = 0
async function person() {
  counter += 1
  const username = `carinho_${counter}_${Math.floor(Math.random() * 1e6)}`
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

/** Uma planta que morreu há `hoursAgo` horas (desistiu), direto no banco como dono. */
async function deadPlant(user: string, gardenId: string, hoursAgo: number) {
  const s = await rpc<{ id: string; plant_id: string }>(db, user, 'start_session', { p_garden_id: gardenId })
  await db.query(`update sessions set status = 'failed', fail_reason = 'gave_up', ended_at = now() - make_interval(hours => $2) where id = $1`, [s.id, hoursAgo])
  await db.query(`update plants set status = 'dead', ended_at = now() - make_interval(hours => $2) where id = $1`, [s.plant_id, hoursAgo])
  return s.plant_id
}

/** Sessão concluída de `start` a `end` minutos atrás. */
async function completedBetween(user: string, gardenId: string, startAgo: number, endAgo: number) {
  const s = await rpc<{ id: string }>(db, user, 'start_session', { p_garden_id: gardenId })
  await db.query(
    `update sessions set status = 'completed', started_at = now() - make_interval(mins => $2), ended_at = now() - make_interval(mins => $3)
      where id = $1`,
    [s.id, startAgo, endAgo],
  )
}

describe('regar', () => {
  it('rebrota a seca mais recente do jardim; o status continua dead', async () => {
    const [a, b] = [await person(), await person()]
    await befriend(a, b)
    const garden = await createGarden(db, b.id, { name: 'Faculdade' })
    const old = await deadPlant(b.id, garden.id, 48)
    const recent = await deadPlant(b.id, garden.id, 2)

    expect(await rpc(db, a.id, 'water_garden', { p_garden: garden.id })).toBe(recent)
    const { rows: after } = await db.query<{ id: string; status: string; revived_at: string | null; revived_by: string | null }>(
      'select id, status, revived_at, revived_by from plants where id in ($1, $2)',
      [old, recent],
    )
    expect(after.find((p) => p.id === recent)).toMatchObject({ status: 'dead', revived_by: a.id })
    expect(after.find((p) => p.id === old)?.revived_at).toBeNull()

    const unseen = await rows<{ kind: string; notes: string[] }>(b.id, 'select * from unseen_gifts()')
    expect(unseen).toEqual([expect.objectContaining({ kind: 'water', notes: ['Faculdade'] })])
  })

  it('regada antiga, sem jardim (app de antes da troca), não gasta a do dia', async () => {
    const [a, b] = [await person(), await person()]
    await befriend(a, b)
    const garden = await createGarden(db, b.id)
    await db.query(`insert into gifts (from_id, to_id, kind) values ($1, $2, 'water')`, [a.id, b.id])
    expect(await rpc(db, a.id, 'water_garden', { p_garden: garden.id })).toBeNull()
  })

  it('uma regada por amigo por dia; sem seca pra rebrotar devolve null', async () => {
    const [a, b] = [await person(), await person()]
    await befriend(a, b)
    const one = await createGarden(db, b.id)
    const two = await createGarden(db, b.id, { name: 'Treino' })
    expect(await rpc(db, a.id, 'water_garden', { p_garden: one.id })).toBeNull()
    await expect(rpc(db, a.id, 'water_garden', { p_garden: two.id })).rejects.toMatchObject({ code: 'SP008' })
  })

  it('quem não é amigo não rega; ninguém rega o próprio jardim', async () => {
    const [a, c] = [await person(), await person()]
    const garden = await createGarden(db, a.id)
    await expect(rpc(db, c.id, 'water_garden', { p_garden: garden.id })).rejects.toMatchObject({ code: 'SP007' })
    await expect(rpc(db, a.id, 'water_garden', { p_garden: garden.id })).rejects.toMatchObject({ code: 'SP007' })
  })

  it('a regada aparece em garden_stats (dono) e em friend_garden_care (amigo)', async () => {
    const [a, b, c] = [await person(), await person(), await person()]
    await befriend(a, b)
    const garden = await createGarden(db, b.id)
    await rpc(db, a.id, 'water_garden', { p_garden: garden.id })
    const [mine] = await rows<{ last_watered_at: string | null }>(b.id, 'select last_watered_at from garden_stats where garden_id = $1', [garden.id])
    expect(mine.last_watered_at).not.toBeNull()
    const care = await rows<{ garden_id: string; last_watered_at: string | null }>(a.id, 'select * from friend_garden_care($1)', [b.id])
    expect(care).toEqual([expect.objectContaining({ garden_id: garden.id, last_watered_at: expect.anything() })])
    await expect(rows(c.id, 'select * from friend_garden_care($1)', [b.id])).rejects.toMatchObject({ code: 'SP007' })
  })

  it('rebrotar não conta como planta viva nem mexe nas estatísticas', async () => {
    const [a, b] = [await person(), await person()]
    await befriend(a, b)
    const garden = await createGarden(db, b.id)
    await deadPlant(b.id, garden.id, 1)
    const [before] = await rows<{ completed: number; failed: number }>(b.id, 'select completed, failed from garden_stats where garden_id = $1', [garden.id])
    await rpc(db, a.id, 'water_garden', { p_garden: garden.id })
    const [after] = await rows<{ completed: number; failed: number }>(b.id, 'select completed, failed from garden_stats where garden_id = $1', [garden.id])
    expect(after).toEqual(before)
    const { rows: counts } = await db.query<{ n: number }>(`select count(*)::int as n from plants where garden_id = $1 and status <> 'dead'`, [garden.id])
    expect(counts[0].n).toBe(0)
  })
})

describe('bilhete na flor', () => {
  it('quem plantou e o dono leem; outro amigo vê a flor sem o bilhete', async () => {
    const [a, b, c] = [await person(), await person(), await person()]
    await befriend(a, b)
    await befriend(c, b)
    const garden = await createGarden(db, b.id)
    const flower = await rpc<{ note: string }>(db, a.id, 'plant_flower', { p_garden: garden.id, p_color: '#f08fb0', p_note: '  boa prova amanhã  ' })
    expect(flower.note).toBe('boa prova amanhã')
    const owner = await rows<{ note: string | null }>(b.id, 'select * from garden_flowers($1)', [garden.id])
    const planter = await rows<{ note: string | null }>(a.id, 'select * from garden_flowers($1)', [garden.id])
    const other = await rows<{ note: string | null; from_username: string }>(c.id, 'select * from garden_flowers($1)', [garden.id])
    expect(owner[0].note).toBe('boa prova amanhã')
    expect(planter[0].note).toBe('boa prova amanhã')
    expect(other[0]).toMatchObject({ note: null, from_username: a.username })
  })

  it('bilhete em branco vira sem bilhete; mais de 80 letras é recusado', async () => {
    const [a, b, d] = [await person(), await person(), await person()]
    await befriend(a, b)
    await befriend(d, b)
    const garden = await createGarden(db, b.id)
    await expect(rpc(db, a.id, 'plant_flower', { p_garden: garden.id, p_color: '#f08fb0', p_note: 'x'.repeat(81) })).rejects.toMatchObject({ code: 'SP005' })
    const blank = await rpc<{ note: string | null }>(db, a.id, 'plant_flower', { p_garden: garden.id, p_color: '#f08fb0', p_note: '   ' })
    expect(blank.note).toBeNull()
    // e sem passar o bilhete, como o app antigo fazia
    const plain = await rpc<{ note: string | null }>(db, d.id, 'plant_flower', { p_garden: garden.id, p_color: '#7fb4f0' })
    expect(plain.note).toBeNull()
  })
})

describe('sem placar de corações', () => {
  it('o hearts_between saiu (mandados × recebidos parecia competição)', async () => {
    const { rows: found } = await db.query<{ n: number }>(`select count(*)::int as n from pg_proc where proname = 'hearts_between'`)
    expect(found[0].n).toBe(0)
  })
})

describe('focar juntos', () => {
  it('amigo com foco rodando aparece; sem heartbeat recente ou quem não é amigo, não', async () => {
    const [a, b, c] = [await person(), await person(), await person()]
    await befriend(a, b)
    const gb = await createGarden(db, b.id, { name: 'Faculdade' })
    const gc = await createGarden(db, c.id)
    await rpc(db, b.id, 'start_session', { p_garden_id: gb.id })
    await rpc(db, c.id, 'start_session', { p_garden_id: gc.id })
    const now = await rows<{ user_id: string; garden_name: string; ends_at: string }>(a.id, 'select * from friends_focusing()')
    expect(now).toEqual([expect.objectContaining({ user_id: b.id, garden_name: 'Faculdade' })])

    await db.query(`update sessions set last_heartbeat_at = now() - interval '5 minutes' where user_id = $1`, [b.id])
    expect(await rows(a.id, 'select * from friends_focusing()')).toEqual([])
  })

  it('mural: sessões concluídas que se cruzam 10 min ou mais viram "focaram juntos"', async () => {
    const [a, b, c] = [await person(), await person(), await person()]
    await befriend(a, b)
    await befriend(a, c)
    const ga = await createGarden(db, a.id)
    const gb = await createGarden(db, b.id)
    const gc = await createGarden(db, c.id)
    // a: de 60 a 35 min atrás; b: de 50 a 25 (cruzam 15 min); c: de 40 a 15 (cruzam só 5)
    await completedBetween(a.id, ga.id, 60, 35)
    await completedBetween(b.id, gb.id, 50, 25)
    await completedBetween(c.id, gc.id, 40, 15)
    const feed = await rows<{ kind: string; user_id: string; username: string; detail: string; is_me: boolean }>(a.id, 'select * from friend_feed()')
    const together = feed.filter((e) => e.kind === 'together')
    expect(together).toEqual([expect.objectContaining({ user_id: b.id, username: b.username, detail: '15', is_me: false })])
    // o evento não se aplaude
    const key = (await rows<{ event_key: string; kind: string }>(a.id, 'select * from friend_feed()')).find((e) => e.kind === 'together')!.event_key
    await expect(rpc(db, a.id, 'clap', { p_to: b.id, p_event_key: key })).rejects.toMatchObject({ code: 'SP006' })
  })
})

describe('permissões', () => {
  it('visitante sem login não chama as funções novas', async () => {
    const someone = await person()
    await expect(rpc(db, null, 'water_garden', { p_garden: someone.id })).rejects.toThrow()
    await expect(rows(null as unknown as string, 'select * from friends_focusing()')).rejects.toThrow()
  })
})

describe('rodar de novo', () => {
  it('as migrations do carinho e do ajuste do regar rodam outra vez sem erro', async () => {
    for (const file of ['20261201120000_carinho_ao_vivo.sql', '20261202120000_regar_sem_placar.sql']) {
      const sql = readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8')
      await expect(db.exec(sql)).resolves.toBeDefined()
    }
    // e continua valendo: o hearts_between não volta, porque o ajuste roda depois
    const { rows: found } = await db.query<{ n: number }>(`select count(*)::int as n from pg_proc where proname = 'hearts_between'`)
    expect(found[0].n).toBe(0)
  })
})
