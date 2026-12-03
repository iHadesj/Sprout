// Ruído suave 2D com semente (value noise): números que variam devagar de um ponto pro
// vizinho, em vez de pular como o rng. É o que faz a grama nascer em manchas e o chão ter
// partes mais secas e mais úmidas, como um campo de verdade, sem nenhuma textura baixada.
import { rng } from './random'

/** Ruído entre 0 e 1. `scale` = quantas "manchas" por unidade da cena. */
export function noise2(seed: number, scale = 1): (x: number, z: number) => number {
  // tabela de 256 valores aleatórios, sempre a mesma pra mesma semente
  const random = rng(seed)
  const table = Float32Array.from({ length: 256 }, () => random())
  const perm = Uint8Array.from({ length: 256 }, (_, i) => i)
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[perm[i], perm[j]] = [perm[j], perm[i]]
  }
  const at = (i: number, j: number) => table[perm[(perm[i & 255] + j) & 255]]
  return (x: number, z: number) => {
    const px = x * scale + 100.5
    const pz = z * scale + 100.5
    const i = Math.floor(px)
    const j = Math.floor(pz)
    let fx = px - i
    let fz = pz - j
    fx = fx * fx * (3 - 2 * fx)
    fz = fz * fz * (3 - 2 * fz)
    const a = at(i, j)
    const b = at(i + 1, j)
    const c = at(i, j + 1)
    const d = at(i + 1, j + 1)
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz
  }
}

/** Duas camadas de ruído (manchas grandes + detalhe): fica menos "bolha" e mais natural. */
export function patches(seed: number, scale = 1): (x: number, z: number) => number {
  const big = noise2(seed, scale)
  const small = noise2(seed + 1013, scale * 2.7)
  return (x, z) => big(x, z) * 0.72 + small(x, z) * 0.28
}
