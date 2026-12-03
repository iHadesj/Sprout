// Gramado do campo e do cerrado: as peças (tufos de lâminas) e onde cada uma nasce.
//
// O que deixa um gramado com cara de real, mesmo low poly:
// - lâminas de alturas e inclinações diferentes, as altas curvadas (dois gomos, não um
//   triângulo reto), saindo de um mesmo ponto como uma touceira;
// - densidade em MANCHAS (ruído suave), não espalhada por igual: tem lugar fechado e lugar
//   ralo;
// - capim mais alto onde ninguém pisa: na beirada da ilha, em volta das pedras e perto dos
//   troncos das árvores grandes; mais baixo no meio;
// - cor variando por tufo (instanceColor): partes mais secas e claras, partes mais verdes,
//   e mais escuro na sombra das copas.
// Tudo isso são poucas geometrias desenhadas centenas de vezes (InstancedMesh): uma chamada
// à GPU por tipo de tufo. Perto de muda e semente não nasce capim alto (não pode esconder a
// planta que a pessoa está cultivando).
import { Color, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three'
import type { Biome } from '../features/gardens/gardenOptions'
import { MeshBuilder } from './meshBuilder'
import { patches } from './noise'
import { clamp, rng, smooth } from './random'

const TAU = Math.PI * 2

export interface Canopy {
  x: number
  z: number
  /** raio da copa (a sombra embaixo dela) */
  r: number
}

interface BladeOptions {
  blades: number
  /** altura mínima e máxima das lâminas */
  height: [number, number]
  /** quão longe do centro do tufo as lâminas nascem */
  spread: number
  /** largura da base da lâmina */
  width: number
  /** 1 = triângulo reto (capim baixo); 2 = lâmina curvada em dois gomos (capim alto) */
  segments: 1 | 2
  /** raiz, meio e ponta */
  colors: [Color, Color, Color]
  /** quantas lâminas ganham a "cabecinha" de semente na ponta (capim-dourado) */
  heads?: number
  headColor?: Color
  seed: number
}

/** Uma touceira: lâminas que saem quase do mesmo ponto e abrem pra fora. */
export function bladeTuftGeometry(o: BladeOptions): BufferGeometry {
  const random = rng(o.seed)
  const b = new MeshBuilder(random, 0.06)
  const [root, mid, tip] = o.colors
  for (let k = 0; k < o.blades; k++) {
    const a = (k / o.blades) * TAU + (random() - 0.5) * 0.9
    const out = new Vector3(Math.cos(a), 0, Math.sin(a))
    const base = out.clone().multiplyScalar(o.spread * (0.2 + random() * 0.8))
    const h = o.height[0] + random() * (o.height[1] - o.height[0])
    // a lâmina não fica de frente pra fora: gira um pouco no próprio eixo (some o "leque")
    const twist = a + Math.PI / 2 + (random() - 0.5) * 1.2
    const side = new Vector3(Math.cos(twist), 0, Math.sin(twist)).multiplyScalar(o.width * (0.8 + random() * 0.4))
    const lean = 0.18 + random() * 0.32
    if (o.segments === 1) {
      const top = base.clone().addScaledVector(out, lean * h).setY(h)
      b.triangle(base.clone().sub(side), base.clone().add(side), top, root, root, tip, 1)
      continue
    }
    // curvada com só 2 triângulos: base, um "joelho" num dos lados e a ponta caindo pra fora.
    // O joelho inclina pouco e a ponta muito: a lâmina dobra como capim de verdade.
    const knee = base.clone().addScaledVector(out, lean * h * 0.3).add(side.clone().multiplyScalar(0.55)).setY(h * 0.56)
    const top = base.clone().addScaledVector(out, lean * h * 1.25).setY(h * 0.95)
    b.triangle(base.clone().sub(side), base.clone().add(side), knee, root, root, mid, 1)
    b.triangle(base.clone().sub(side), knee, top, root, mid, tip, 1)
    if (o.heads && k < o.heads && o.headColor) {
      // cabecinha de semente: um triângulo dourado na ponta (o material é dos dois lados)
      const up = top.clone().addScaledVector(out, 0.012).setY(top.y + 0.04)
      const s = side.clone().normalize().multiplyScalar(0.014)
      const head = o.headColor
      b.triangle(top.clone().sub(s), top.clone().add(s), up, head, head, head.clone().offsetHSL(0, 0, 0.12), 1)
    }
  }
  return b.build()
}

const hex = (c: string) => new Color(c)

/** As duas touceiras de cada bioma: a baixa (que forra) e a alta (das bordas e das manchas). */
export function meadowGeometries(biome: Exclude<Biome, 'neve'>): { short: BufferGeometry; tall: BufferGeometry } {
  if (biome === 'cerrado') {
    return {
      short: bladeTuftGeometry({
        blades: 6,
        height: [0.06, 0.12],
        spread: 0.045,
        width: 0.011,
        segments: 1,
        colors: [hex('#8f7637'), hex('#b8994a'), hex('#e6d091')],
        seed: 31,
      }),
      // capim-dourado: touceira alta, fininha, com as cabecinhas de semente brilhando
      tall: bladeTuftGeometry({
        blades: 6,
        height: [0.24, 0.4],
        spread: 0.05,
        width: 0.009,
        segments: 2,
        colors: [hex('#8a6f32'), hex('#c9a650'), hex('#efd68a')],
        heads: 3,
        headColor: hex('#e8b843'),
        seed: 37,
      }),
    }
  }
  return {
    short: bladeTuftGeometry({
      blades: 6,
      height: [0.06, 0.14],
      spread: 0.075,
      width: 0.013,
      segments: 1,
      colors: [hex('#5d8a43'), hex('#86b05e'), hex('#c4dc98')],
      seed: 41,
    }),
    tall: bladeTuftGeometry({
      blades: 5,
      height: [0.16, 0.27],
      spread: 0.05,
      width: 0.014,
      segments: 2,
      colors: [hex('#4f7d3b'), hex('#7ea956'), hex('#cfe2a0')],
      seed: 43,
    }),
  }
}

export interface MeadowInstance {
  matrix: Matrix4
  color: Color
}

export interface MeadowPlan {
  short: MeadowInstance[]
  tall: MeadowInstance[]
}

interface MeadowInput {
  radius: number
  seed: number
  biome: Exclude<Biome, 'neve'>
  /** todas as plantas (nada nasce em cima delas) */
  spots: { position_x: number; position_z: number }[]
  /** só as árvores grandes: em volta delas o capim sobe e fica na sombra */
  canopies: Canopy[]
  rocks: { x: number; z: number; size: number }[]
  heightAt: (x: number, z: number) => number
  /** 1 = normal; menos em aparelho fraco */
  detail: number
}

/** Quantos tufos por unidade² de ilha. */
const DENSITY: Record<Exclude<Biome, 'neve'>, number> = { campo: 72, cerrado: 60 }
/** Teto, pra ilha muito grande não explodir em grama. */
const MAX_TUFTS = 3200

export function planMeadow({ radius, seed, biome, spots, canopies, rocks, heightAt, detail }: MeadowInput): MeadowPlan {
  const random = rng(seed + 401)
  const clumps = patches(seed + 7, 0.75)
  const dryness = patches(seed + 19, 0.45)
  const target = Math.round(Math.min(MAX_TUFTS, DENSITY[biome] * radius * radius) * detail)
  const plan: MeadowPlan = { short: [], tall: [] }
  const q = new Quaternion()
  const yAxis = new Vector3(0, 1, 0)
  const position = new Vector3()
  const scale = new Vector3()
  const isCanopy = (p: { position_x: number; position_z: number }) => canopies.some((c) => Math.abs(c.x - p.position_x) < 1e-6 && Math.abs(c.z - p.position_z) < 1e-6)
  // muda, broto e semente: o que não é árvore grande (o capim alto não pode tapar)
  const small = spots.filter((p) => !isCanopy(p))
  const lush = new Color()
  const dry = biome === 'cerrado' ? new Color(1.1, 1.02, 0.86) : new Color(1.08, 1.05, 0.82)
  const wet = biome === 'cerrado' ? new Color(0.86, 0.88, 0.78) : new Color(0.84, 0.95, 0.8)
  const shade = new Color(0.72, 0.8, 0.74)

  for (let n = 0; n < target * 3 && plan.short.length + plan.tall.length < target; n++) {
    const r = radius * 0.94 * Math.sqrt(random())
    const a = random() * TAU
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r

    let nearest = Infinity
    for (const p of spots) nearest = Math.min(nearest, Math.hypot(p.position_x - x, p.position_z - z))
    if (nearest < 0.17) continue // em cima do tronco / do montinho de terra

    const edge = smooth(0.7, 0.96, r / radius)
    const clump = clumps(x, z)
    // manchas: o fechado é bem fechado e o ralo é ralo (mas nunca careca de vez)
    const density = 0.14 + 0.86 * smooth(0.3, 0.68, clump) + edge * 0.35
    if (random() > density) continue

    let underCanopy = 0
    for (const c of canopies) underCanopy = Math.max(underCanopy, 1 - smooth(c.r * 0.45, c.r * 1.25, Math.hypot(c.x - x, c.z - z)))
    let byRock = 0
    for (const s of rocks) byRock = Math.max(byRock, 1 - smooth(s.size * 1.2, s.size * 3.2, Math.hypot(s.x - x, s.z - z)))
    let nearSmall = Infinity
    for (const p of small) nearSmall = Math.min(nearSmall, Math.hypot(p.position_x - x, p.position_z - z))

    const tallScore = edge * 0.9 + byRock * 0.8 + underCanopy * 0.45 + smooth(0.62, 0.85, clump) * 0.5 + random() * 0.25
    const tall = tallScore > 0.62 && nearSmall > 0.55

    q.setFromAxisAngle(yAxis, random() * TAU)
    const s = (tall ? 0.85 : 0.8) + random() * 0.45
    const grow = 1 + edge * 0.25 + byRock * 0.2
    position.set(x, heightAt(x, z) - 0.008, z)
    scale.set(s, s * (0.75 + random() * 0.5) * grow, s)
    const matrix = new Matrix4().compose(position, q, scale)

    // cor: seco nas manchas secas, mais verde nas úmidas, escuro debaixo das copas
    const d = dryness(x, z)
    lush.copy(wet).lerp(dry, smooth(0.32, 0.72, d))
    lush.lerp(shade, underCanopy * 0.65)
    const k = 0.95 + random() * 0.1
    const color = new Color(clamp(lush.r * k, 0, 1.3), clamp(lush.g * k, 0, 1.3), clamp(lush.b * k, 0, 1.3))
    ;(tall ? plan.tall : plan.short).push({ matrix, color })
  }
  return plan
}

// ---------- capim caindo pela beirada ----------

/**
 * Franja da beirada: lâminas que saem do lábio de grama pra fora (+x) e caem pela borda, como
 * capim que cresceu demais na beira do barranco. Ficam paradas: o vento só mexe no que está
 * acima do chão (y > 0).
 */
export function fringeGeometry(biome: Exclude<Biome, 'neve'>): BufferGeometry {
  const random = rng(53)
  const b = new MeshBuilder(random, 0.07)
  const [root, mid, tip] =
    biome === 'cerrado' ? [hex('#8f7637'), hex('#bf9f4d'), hex('#e9d391')] : [hex('#4f7d3b'), hex('#7ea956'), hex('#bcd98d')]
  for (let k = 0; k < 6; k++) {
    const z = (k / 5 - 0.5) * 0.16 + (random() - 0.5) * 0.03
    const length = 0.12 + random() * 0.12
    const w = 0.012 + random() * 0.004
    const base = new Vector3(-0.02, 0.01, z)
    // sai quase reto pra fora e dobra pra baixo
    const knee = new Vector3(0.045 + random() * 0.02, -0.015, z + (random() - 0.5) * 0.03)
    const end = new Vector3(0.07 + random() * 0.04, -length, z + (random() - 0.5) * 0.05)
    b.triangle(base.clone().setZ(z - w), base.clone().setZ(z + w), knee, root, root, mid, 1)
    b.triangle(base.clone().setZ(z - w), knee, end, root, mid, tip, 1)
  }
  return b.build()
}

/** Pontos da franja ao longo do contorno, virados pra fora, com cor um pouco variada. */
export function planFringe(rim: Vector3[], seed: number, detail: number): MeadowInstance[] {
  const random = rng(seed + 503)
  const out: MeadowInstance[] = []
  const per = Math.max(1, Math.round(3 * detail))
  const q = new Quaternion()
  const yAxis = new Vector3(0, 1, 0)
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i]
    const c = rim[(i + 1) % rim.length]
    for (let k = 0; k < per; k++) {
      if (random() < 0.25) continue // falhas: a franja não é uma cortina
      const t = (k + 0.2 + random() * 0.6) / per
      const p = a.clone().lerp(c, t)
      const angle = Math.atan2(p.z, p.x)
      // o lábio de grama sai ~3,5% pra fora e um pouco abaixo do topo
      const at = new Vector3(p.x * 1.03, p.y - 0.07, p.z * 1.03)
      q.setFromAxisAngle(yAxis, -angle + (random() - 0.5) * 0.4)
      const s = 0.8 + random() * 0.5
      const k2 = 0.92 + random() * 0.16
      out.push({ matrix: new Matrix4().compose(at, q, new Vector3(s, s * (0.8 + random() * 0.5), s)), color: new Color(k2, k2, k2) })
    }
  }
  return shuffle(out, random)
}

/** Embaralha (com semente): quando o monitor de desempenho desenha só os primeiros, rareia por igual. */
export function shuffle<T>(list: T[], random: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}
