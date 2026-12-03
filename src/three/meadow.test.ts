import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { planFlora } from './flora'
import { planFringe, planMeadow } from './meadow'

const flat = () => 0
const spots = [
  { position_x: 1, position_z: 0.5 }, // árvore grande
  { position_x: -1.2, position_z: -0.4 }, // muda (não é copa)
]
const canopies = [{ x: 1, z: 0.5, r: 0.78 }]
const base = { radius: 3, seed: 123, spots, canopies, rocks: [{ x: 2.2, z: -1.5, size: 0.2 }], heightAt: flat, detail: 1 }
const where = (m: { elements: number[] }) => ({ x: m.elements[12], z: m.elements[14] })

describe('gramado', () => {
  it('sai igual pra mesma semente', () => {
    const a = planMeadow({ ...base, biome: 'campo' })
    const b = planMeadow({ ...base, biome: 'campo' })
    expect(a.short.length).toBe(b.short.length)
    expect(a.tall.map((t) => where(t.matrix))).toEqual(b.tall.map((t) => where(t.matrix)))
  })

  it('não nasce em cima das plantas e não põe capim alto perto da muda', () => {
    const plan = planMeadow({ ...base, biome: 'campo' })
    for (const t of [...plan.short, ...plan.tall]) {
      const p = where(t.matrix)
      for (const s of spots) expect(Math.hypot(p.x - s.position_x, p.z - s.position_z)).toBeGreaterThanOrEqual(0.17)
    }
    for (const t of plan.tall) {
      const p = where(t.matrix)
      expect(Math.hypot(p.x + 1.2, p.z + 0.4)).toBeGreaterThan(0.55)
    }
  })

  it('aparelho fraco desenha menos', () => {
    const full = planMeadow({ ...base, biome: 'cerrado' })
    const light = planMeadow({ ...base, biome: 'cerrado', detail: 0.6 })
    const n = (p: typeof full) => p.short.length + p.tall.length
    expect(n(light)).toBeLessThan(n(full) * 0.7)
    expect(n(light)).toBeGreaterThan(0)
  })

  it('a franja tem um tufo por pedaço da borda, embaralhado (rarear não abre buraco num lado só)', () => {
    const rim = Array.from({ length: 22 }, (_, i) => new Vector3(Math.cos((i / 22) * Math.PI * 2) * 3, 0, Math.sin((i / 22) * Math.PI * 2) * 3))
    const fringe = planFringe(rim, 9, 1)
    expect(fringe.length).toBeGreaterThan(30)
    const firstThird = fringe.slice(0, Math.floor(fringe.length / 3)).map((f) => Math.atan2(where(f.matrix).z, where(f.matrix).x))
    // o primeiro terço cobre a volta toda, não só um arco
    expect(Math.max(...firstThird) - Math.min(...firstThird)).toBeGreaterThan(4)
  })
})

describe('flores, trevo e samambaia', () => {
  it('flor longe das plantas; samambaia só no campo e perto das árvores grandes', () => {
    const campo = planFlora({ ...base, biome: 'campo' })
    for (const m of [...campo.garden, ...campo.white, ...campo.yellow]) {
      const p = where(m)
      for (const s of spots) expect(Math.hypot(p.x - s.position_x, p.z - s.position_z)).toBeGreaterThanOrEqual(0.4)
    }
    expect(campo.ferns.length).toBeGreaterThan(0)
    for (const m of campo.ferns) {
      const p = where(m)
      expect(Math.hypot(p.x - 1, p.z - 0.5)).toBeLessThan(0.8)
    }
    const cerrado = planFlora({ ...base, biome: 'cerrado' })
    expect(cerrado.ferns).toEqual([])
    expect(cerrado.clover).toEqual([])
  })
})
