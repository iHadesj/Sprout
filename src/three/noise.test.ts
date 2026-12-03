import { describe, expect, it } from 'vitest'
import { noise2, patches } from './noise'

describe('ruído suave', () => {
  it('fica entre 0 e 1 e é igual pra mesma semente', () => {
    const a = noise2(42, 1.3)
    const b = noise2(42, 1.3)
    for (let k = 0; k < 200; k++) {
      const x = Math.sin(k) * 7
      const z = Math.cos(k * 1.7) * 7
      const v = a(x, z)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
      expect(b(x, z)).toBe(v)
    }
  })

  it('varia devagar: pontos vizinhos dão valores parecidos', () => {
    const n = patches(7, 0.8)
    for (let k = 0; k < 100; k++) {
      const x = k * 0.37 - 15
      expect(Math.abs(n(x, 1) - n(x + 0.01, 1))).toBeLessThan(0.05)
    }
  })

  it('sementes diferentes dão campos diferentes', () => {
    const a = noise2(1)
    const b = noise2(2)
    const diff = [0.3, 1.7, 2.9, 4.1].reduce((sum, x) => sum + Math.abs(a(x, x * 0.5) - b(x, x * 0.5)), 0)
    expect(diff).toBeGreaterThan(0.1)
  })
})
