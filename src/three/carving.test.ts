import { describe, expect, it } from 'vitest'
import { carvingField, paintCarving } from './carving'

const field = carvingField(256)
const { color, normal } = paintCarving(field)
const at = (x: number, y: number) => Math.floor(y / 2) * 256 + Math.floor(x / 2) // coordenadas do desenho (512)
const light = (i: number) => 0.3 * color[i * 4] + 0.59 * color[i * 4 + 1] + 0.11 * color[i * 4 + 2]

/** Pontos no meio de cada letra e na madeira limpa entre elas. */
const E = at(140, 235)
const PLUS = at(256, 233)
const F = at(313, 235)
const WOOD = [at(216, 190), at(290, 290), at(256, 380)]

describe('entalhe', () => {
  it('o E, o + e o F são cortes fundos, e a madeira entre eles não', () => {
    for (const i of [E, PLUS, F]) expect(field.height[i]).toBeLessThan(-18)
    for (const i of WOOD) expect(field.height[i]).toBeGreaterThan(-13)
  })

  it('dá pra ler: as letras são bem mais escuras que a madeira', () => {
    const letters = Math.max(...[E, PLUS, F].map(light))
    const wood = Math.min(...WOOD.map(light))
    expect(wood / letters).toBeGreaterThan(2.5)
  })

  it('fora do coração é transparente, dentro é opaco', () => {
    for (const [x, y] of [[4, 4], [508, 4], [4, 508], [508, 508]]) expect(color[at(x, y) * 4 + 3]).toBe(0)
    for (const i of [E, PLUS, F, ...WOOD]) expect(color[i * 4 + 3]).toBe(255)
  })

  it('o relevo tem direção: as duas paredes de um corte apontam pra lados opostos', () => {
    // a haste do F, a mesma altura, um tico pra cada lado do fundo
    const left = normal[at(306, 262) * 4] - 127.5
    const right = normal[at(320, 262) * 4] - 127.5
    expect(left).toBeGreaterThan(20)
    expect(right).toBeLessThan(-20)
  })
})
