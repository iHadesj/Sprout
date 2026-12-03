// Plantinhas do chão, que não são do jogo (só cenário): flores do campo, trevo e samambaia.
//
// Flor de verdade não nasce espalhada por igual: nasce em canteirinho, várias da mesma espécie
// juntas. Aqui cada canteiro é de um tipo (na cor do jardim, branca ou amarela), com 5 a 10
// flores num raio pequeno. O trevo forra as partes úmidas (as mesmas manchas da grama), e a
// samambaia fica na sombra das árvores grandes, perto do tronco.
// Tudo instanciado: uma chamada à GPU por tipo. Nada nasce em cima das plantas da pessoa.
import { Color, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three'
import type { Biome } from '../features/gardens/gardenOptions'
import { shuffle, type Canopy } from './meadow'
import { MeshBuilder } from './meshBuilder'
import { patches } from './noise'
import { rng } from './random'

const TAU = Math.PI * 2
const hex = (c: string) => new Color(c)
const STEM = hex('#4d9a4a')
const GOLD = hex('#f4c34a')

/** Margarida: miolo dourado e pétalas compridas em volta, num cabinho fino. */
export function daisyGeometry(petalHex: string, petals = 8, size = 0.075): BufferGeometry {
  const b = new MeshBuilder(rng(61), 0.05)
  const petal = hex(petalHex)
  const shade = petal.clone().offsetHSL(0, 0, -0.08)
  const top = 0.1 + size * 0.2
  const center = new Vector3(0, top, 0)
  b.triangle(new Vector3(-0.005, 0, 0), new Vector3(0.005, 0, 0), center, STEM, STEM, STEM, 1)
  for (let k = 0; k < petals; k++) {
    const a = (k / petals) * TAU
    const tip = new Vector3(Math.cos(a) * size, top + 0.012, Math.sin(a) * size)
    const side = new Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(size * 0.2)
    b.triangle(center.clone().add(side), center.clone().sub(side), tip, shade, shade, petal)
  }
  const ring = [0, 1, 2, 3, 4].map((k) => {
    const a = (k / 5) * TAU + 0.6
    return new Vector3(Math.cos(a) * size * 0.28, top + 0.008, Math.sin(a) * size * 0.28)
  })
  b.fan(center.clone().setY(top + 0.02), ring, GOLD)
  return b.build()
}

/** Botão-de-ouro: copinho de 5 pétalas amarelas, mais baixo e fechadinho. */
export function buttercupGeometry(): BufferGeometry {
  const b = new MeshBuilder(rng(67), 0.05)
  const yellow = hex('#f6d04d')
  const deep = hex('#d9a62a')
  const base = new Vector3(0, 0.085, 0)
  b.triangle(new Vector3(-0.004, 0, 0), new Vector3(0.004, 0, 0), base, STEM, STEM, STEM, 1)
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU
    const out = new Vector3(Math.cos(a), 0, Math.sin(a))
    const side = new Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.022)
    const tip = base.clone().addScaledVector(out, 0.036).setY(base.y + 0.03)
    b.triangle(base, tip.clone().add(side), tip.clone().sub(side), deep, yellow, yellow)
  }
  return b.build()
}

/** Trevo: três touceirinhas de três folhas em coração, rentes ao chão. */
export function cloverGeometry(): BufferGeometry {
  const random = rng(71)
  const b = new MeshBuilder(random, 0.08)
  const dark = hex('#3f7a3c')
  const light = hex('#7fb560')
  for (let c = 0; c < 3; c++) {
    const at = new Vector3(Math.cos(c * 2.2) * 0.06, 0, Math.sin(c * 2.2) * 0.06)
    const h = 0.035 + random() * 0.03
    const hub = at.clone().setY(h)
    b.triangle(at.clone().setX(at.x - 0.003), at.clone().setX(at.x + 0.003), hub, dark, dark, dark, 1)
    const turn = random() * TAU
    for (let k = 0; k < 3; k++) {
      const a = turn + (k / 3) * TAU
      const out = new Vector3(Math.cos(a), 0, Math.sin(a))
      const side = new Vector3(-Math.sin(a), 0, Math.cos(a))
      // folha em coração: dois lóbulos (dois triângulos que se abrem na ponta)
      const tip = hub.clone().addScaledVector(out, 0.032).setY(h + 0.006)
      for (const s of [-1, 1]) {
        const lobe = tip.clone().addScaledVector(side, s * 0.016)
        b.triangle(hub, s > 0 ? tip : lobe, s > 0 ? lobe : tip, dark, light, light, 1)
      }
    }
  }
  return b.build()
}

/** Samambaia: frondes arqueadas, cada uma com folíolos alternados que diminuem até a ponta. */
export function fernGeometry(): BufferGeometry {
  const random = rng(73)
  const b = new MeshBuilder(random, 0.07)
  const colors = [hex('#2f6438'), hex('#4c8a45'), hex('#8fc26a')]
  const fronds = 5
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * TAU + random() * 0.5
    const out = new Vector3(Math.cos(a), 0, Math.sin(a))
    const side = new Vector3(-Math.sin(a), 0, Math.cos(a))
    const length = 0.22 + random() * 0.08
    // a nervura central sobe e arqueia pra fora (como uma parábola)
    const at = (t: number) => out.clone().multiplyScalar(length * t).setY(length * (0.95 * t - 0.75 * t * t))
    const steps = 5
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps
      const t1 = (i + 1) / steps
      const p0 = at(t0)
      const p1 = at(t1)
      const width = 0.045 * (1 - t0 * 0.8)
      const color = colors[i < 2 ? 0 : i < 4 ? 1 : 2]
      const light = colors[Math.min(2, (i < 2 ? 0 : i < 4 ? 1 : 2) + 1)]
      // folíolo de cada lado, alternados (um sai um pouco antes que o outro)
      for (const s of [-1, 1]) {
        const root = s > 0 ? p0 : p0.clone().lerp(p1, 0.4)
        const leaf = root.clone().addScaledVector(side, s * width).addScaledVector(out, 0.012).setY(root.y - 0.008)
        b.triangle(root, p1, leaf, color, color, light, 1)
      }
    }
  }
  return b.build()
}

export interface FloraPlan {
  /** canteiros na cor do jardim, brancos e amarelos */
  garden: Matrix4[]
  white: Matrix4[]
  yellow: Matrix4[]
  clover: Matrix4[]
  ferns: Matrix4[]
}

interface FloraInput {
  radius: number
  seed: number
  biome: Exclude<Biome, 'neve'>
  spots: { position_x: number; position_z: number }[]
  canopies: Canopy[]
  heightAt: (x: number, z: number) => number
  detail: number
}

export function planFlora({ radius, seed, biome, spots, canopies, heightAt, detail }: FloraInput): FloraPlan {
  const random = rng(seed + 811)
  const wetness = patches(seed + 19, 0.45) // as mesmas manchas secas/úmidas da grama
  const plan: FloraPlan = { garden: [], white: [], yellow: [], clover: [], ferns: [] }
  const q = new Quaternion()
  const yAxis = new Vector3(0, 1, 0)
  const free = (x: number, z: number, gap: number) =>
    Math.hypot(x, z) < radius * 0.9 && spots.every((p) => Math.hypot(p.position_x - x, p.position_z - z) >= gap)
  const put = (list: Matrix4[], x: number, z: number, size: number) => {
    q.setFromAxisAngle(yAxis, random() * TAU)
    list.push(new Matrix4().compose(new Vector3(x, heightAt(x, z) - 0.005, z), q, new Vector3(size, size * (0.85 + random() * 0.3), size)))
  }

  // canteiros de flor: cada um de um tipo só (no cerrado, mais branco e amarelo que colorido)
  const beds = Math.round((3 + radius * 1.2) * detail)
  const kinds: (keyof FloraPlan)[] = biome === 'cerrado' ? ['yellow', 'white', 'yellow', 'garden'] : ['garden', 'white', 'yellow', 'garden', 'white']
  for (let n = 0, made = 0; n < beds * 6 && made < beds; n++) {
    const r = radius * (0.25 + 0.6 * Math.sqrt(random()))
    const a = random() * TAU
    const cx = Math.cos(a) * r
    const cz = Math.sin(a) * r
    if (!free(cx, cz, 0.6)) continue
    made++
    const kind = kinds[made % kinds.length]
    const count = 5 + Math.floor(random() * 6)
    for (let k = 0; k < count; k++) {
      // mais junto no meio do canteiro, mais solto na beirada
      const d = 0.34 * Math.sqrt(random())
      const t = random() * TAU
      const x = cx + Math.cos(t) * d
      const z = cz + Math.sin(t) * d
      if (free(x, z, 0.4)) put(plan[kind], x, z, 0.8 + random() * 0.45)
    }
  }

  // trevo: só no campo, nas partes úmidas
  if (biome === 'campo') {
    const target = Math.round((8 + radius * radius * 1.6) * detail)
    for (let n = 0; n < target * 6 && plan.clover.length < target; n++) {
      const r = radius * 0.9 * Math.sqrt(random())
      const a = random() * TAU
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      if (wetness(x, z) > 0.45 || !free(x, z, 0.3)) continue
      put(plan.clover, x, z, 0.9 + random() * 0.5)
    }
    // samambaia: 2 ou 3 na sombra de cada árvore grande, perto do tronco
    for (const c of canopies) {
      const count = 2 + Math.floor(random() * 2)
      for (let k = 0; k < count; k++) {
        const a = random() * TAU
        const d = c.r * (0.45 + random() * 0.35)
        const x = c.x + Math.cos(a) * d
        const z = c.z + Math.sin(a) * d
        if (free(x, z, 0.3)) put(plan.ferns, x, z, 0.85 + random() * 0.35)
      }
    }
    shuffle(plan.ferns, random)
  }
  return plan
}
