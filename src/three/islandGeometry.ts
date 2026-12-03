// Ilha flutuante facetada: topo de grama com relevo leve, um "lábio" de grama na beirada
// e, embaixo, camadas de terra e rocha com degraus, que se dissolvem no papel (o shader
// faz o desbotado). O contorno é orgânico (22 lados com uma ondulação suave, em vez de um
// polígono certinho de 9 lados). A cor do jardim tinge levemente a grama.
// Além da geometria, devolve `heightAt(x, z)`: a altura do chão em qualquer ponto do topo,
// pra plantas, grama e pedras pousarem no relevo em vez de flutuar ou afundar.
// O chão não é de uma cor só: manchas suaves (ruído) de verde mais fechado e mais claro, partes
// secas (no cerrado, a terra avermelhada aparecendo) e, debaixo das copas, mais escuro e úmido.
// As manchas usam ruído, não o rng: assim a ilha de quem já tem jardim continua com as mesmas
// pedras e o mesmo relevo (o rng segue sendo chamado na mesma ordem de antes).
import { BufferGeometry, Color, IcosahedronGeometry, Vector3 } from 'three'
import type { Biome } from '../features/gardens/gardenOptions'
import type { Canopy } from './meadow'
import { MeshBuilder } from './meshBuilder'
import { patches } from './noise'
import { rng, smooth } from './random'

const TAU = Math.PI * 2
const SIDES = 22

export interface Spot {
  position_x: number
  position_z: number
}

export interface IslandShape {
  geometry: BufferGeometry
  heightAt: (x: number, z: number) => number
  /** pedras do topo (a grama cresce mais alta em volta delas) */
  rocks: { x: number; z: number; size: number }[]
  /** contorno do topo (anel de fora): o capim que cai pela beirada nasce aqui */
  rim: Vector3[]
}

export const BIOME_COLORS: Record<Biome, { top: [string, string]; rim: string; grass: [string, string] }> = {
  campo: { top: ['#a6c77a', '#8fb767'], rim: '#6e9a4e', grass: ['#7aa458', '#c4dc98'] },
  cerrado: { top: ['#dcc584', '#cbb06a'], rim: '#a98e4b', grass: ['#b39648', '#ecd89c'] },
  // neve: branco frio (azulado nas faces de sombra), lábio de neve e capim seco furando
  neve: { top: ['#f8fbff', '#bed6e9'], rim: '#c3d3e1', grass: ['#8c8a5e', '#cfcba0'] },
}

/** Faixas de terra e rocha, de cima pra baixo (alternando, como estratos). */
const EARTH = ['#8a6444', '#c99c6c', '#a77a55', '#dbb383', '#98704e', '#bf9568'].map((c) => new Color(c))
const ROCK = [new Color('#9a9187'), new Color('#b7aea2')]
/** chão seco: no cerrado a terra avermelhada aparece; no campo a grama só amarela */
const CERRADO_SOIL = new Color('#c48a57')
const CAMPO_DRY = new Color('#c2c27a')

/** Raio da ilha: cabe a planta mais distante do centro com folga (arredondado de 0,25 em 0,25). */
export function islandRadius(plants: Spot[]): number {
  const far = plants.reduce((max, p) => Math.max(max, Math.hypot(p.position_x, p.position_z)), 0)
  return Math.max(3, Math.ceil((far + 1.1) * 4) / 4)
}

/** Profundidade da ilha (a ponta de baixo fica a ~2,9 x isto). Ilhas maiores são mais fundas. */
export function islandDepth(radius: number): number {
  return 0.75 + radius * 0.08
}

export function buildIsland(radius: number, biome: Biome, gardenColor: string, seed: number, plants: Spot[], canopies: Canopy[] = []): IslandShape {
  const random = rng(seed)
  const b = new MeshBuilder(random, 0.05)
  const palette = BIOME_COLORS[biome]
  const snowy = biome === 'neve'
  const tint = new Color(gardenColor)
  // a cor do jardim tinge o chão de leve (na neve, quase nada: neve é branca)
  const grassColors = palette.top.map((c) => new Color(c).lerp(tint, biome === 'neve' ? 0.015 : 0.07))
  const pickGrass = () => grassColors[random() < 0.5 ? 0 : 1]
  const tone = patches(seed + 3, 0.55)
  const dryness = patches(seed + 19, 0.45) // a mesma das manchas secas da grama
  const dryColor = biome === 'cerrado' ? CERRADO_SOIL : CAMPO_DRY
  const shadeTint = new Color()
  /** Cor do chão num vértice: mancha + seca + sombra úmida das copas (+ um tico do sorteio de antes). */
  const groundColor = (p: Vector3) => {
    const picked = pickGrass() // continua sorteando: mantém a sequência do rng (pedras e relevo iguais)
    const color = grassColors[0].clone().lerp(grassColors[1], smooth(0.22, 0.78, tone(p.x, p.z))).lerp(picked, 0.3)
    color.lerp(dryColor, smooth(0.6, 0.86, dryness(p.x, p.z)) * (biome === 'cerrado' ? 0.6 : 0.32))
    let shade = 0
    for (const c of canopies) shade = Math.max(shade, 1 - smooth(c.r * 0.35, c.r * 1.35, Math.hypot(c.x - p.x, c.z - p.z)))
    return color.multiply(shadeTint.setRGB(1 - 0.22 * shade, 1 - 0.1 * shade, 1 - 0.2 * shade))
  }
  const up = new Vector3(0, 1, 0)
  const depth = islandDepth(radius)

  // topo: anéis com o mesmo número de vértices, cada um girado um pouco (facetas tortinhas)
  const rings = Math.max(3, Math.round(radius / 0.95))
  // contorno: soma de ondas suaves (fica entre ~0,9 e ~1,1 do raio), igual pra todos os anéis
  const phases = [random() * TAU, random() * TAU, random() * TAU]
  const outline = (a: number) => 1 + 0.05 * Math.sin(2 * a + phases[0]) + 0.035 * Math.sin(3 * a + phases[1]) + 0.02 * Math.sin(5 * a + phases[2])
  const rimJitter = Array.from({ length: SIDES }, () => 1 + (random() - 0.5) * 0.04)
  const top: Vector3[][] = []
  for (let k = 1; k <= rings; k++) {
    const ring: Vector3[] = []
    const outer = k === rings
    for (let i = 0; i < SIDES; i++) {
      // cada anel gira um pouco (facetas tortinhas), sempre menos de meio passo entre vértices:
      // mais que isso, os quadriláteros entre anéis se cruzam e abrem frestas no gramado
      const angle = (i / SIDES) * TAU + k * (TAU / SIDES) * 0.4
      const r = ((radius * k) / rings) * outline(angle) * (outer ? rimJitter[i] : 1 + (random() - 0.5) * 0.08)
      // relevo: dá pra ver as facetas pela luz, não só pelo contorno
      const x = Math.cos(angle) * r
      const z = Math.sin(angle) * r
      const ground = outer ? -0.03 : (random() - 0.35) * 0.18
      // Cristas largas na direção do vento. Plantas e cervo pousam no mesmo relevo.
      const snowDepth = snowy ? 0.19 + 0.11 * Math.sin(x * 1.6 + z * 0.7 + phases[0]) + 0.06 * Math.cos(z * 2 + phases[1]) : 0
      ring.push(new Vector3(x, ground + snowDepth, z))
    }
    top.push(ring)
  }

  const topTriangles: [Vector3, Vector3, Vector3][] = []
  const snowColor = (p: Vector3) => grassColors[1].clone().lerp(grassColors[0], Math.min(1, Math.max(0, p.y * 3)))
  const topFace = (a: Vector3, c: Vector3, d: Vector3) => {
    topTriangles.push([a, c, d])
    if (snowy) {
      b.triangleFacing(a, c, d, up, snowColor(a), snowColor(c), snowColor(d))
    } else {
      b.triangleFacing(a, c, d, up, groundColor(a), groundColor(c), groundColor(d))
    }
  }
  const center = new Vector3(0, snowy ? 0.24 : 0.06, 0)
  for (let i = 0; i < SIDES; i++) topFace(center, top[0][i], top[0][(i + 1) % SIDES])
  for (let k = 0; k < rings - 1; k++) {
    const inner = top[k]
    const outer = top[k + 1]
    for (let i = 0; i < SIDES; i++) {
      const next = (i + 1) % SIDES
      topFace(inner[i], outer[i], outer[next])
      topFace(inner[i], outer[next], inner[next])
    }
  }

  /** Altura do topo em (x, z): acha o triângulo que contém o ponto e interpola. */
  const heightAt = (x: number, z: number): number => {
    for (const [a, c, d] of topTriangles) {
      const det = (c.z - d.z) * (a.x - d.x) + (d.x - c.x) * (a.z - d.z)
      const wa = ((c.z - d.z) * (x - d.x) + (d.x - c.x) * (z - d.z)) / det
      const wc = ((d.z - a.z) * (x - d.x) + (a.x - d.x) * (z - d.z)) / det
      const wd = 1 - wa - wc
      if (wa >= -1e-4 && wc >= -1e-4 && wd >= -1e-4) return wa * a.y + wc * c.y + wd * d.y
    }
    return 0
  }

  // laterais: o lábio de grama (um pouco pra fora da borda), uma faixa de terra escura e
  // estratos de rocha, cada um um degrau pra dentro, afinando até a ponta
  const layers = [
    { y: -0.12, scale: 1.035, jitter: 0.01, color: new Color(palette.rim) },
    { y: -0.24, scale: 0.97, jitter: 0.02, color: snowy ? new Color('#8eabc4') : new Color(palette.rim).lerp(EARTH[0], 0.7) },
    { y: -0.36, scale: 0.95, jitter: 0.03, color: EARTH[0] },
    { y: -0.75 * depth, scale: 0.88, jitter: 0.06, color: EARTH[1] },
    { y: -0.85 * depth, scale: 0.8, jitter: 0.04, color: EARTH[2] },
    { y: -1.35 * depth, scale: 0.7, jitter: 0.08, color: EARTH[3] },
    { y: -1.45 * depth, scale: 0.6, jitter: 0.05, color: EARTH[4] },
    { y: -2.05 * depth, scale: 0.38, jitter: 0.1, color: EARTH[5] },
  ]
  const rim = top[rings - 1]
  let previous = rim
  layers.forEach((layer, index) => {
    const ring = rim.map((p) => {
      const s = layer.scale * (1 + (random() - 0.5) * layer.jitter * 2)
      const lip = snowy && index < 2 ? 0.055 * Math.sin(p.x * 2 + p.z + phases[1]) : 0
      return new Vector3(p.x * s, layer.y + lip + (index > 2 ? (random() - 0.5) * 0.12 : 0), p.z * s)
    })
    // a face de cima de cada faixa é um pouco mais clara: dá o volume de "degrau"
    const upper = layer.color.clone().offsetHSL(0, 0, 0.05)
    for (let i = 0; i < SIDES; i++) {
      const next = (i + 1) % SIDES
      const out = new Vector3().addVectors(previous[i], previous[next]).setY(0).normalize()
      b.triangleFacing(previous[i], ring[i], ring[next], out, upper, layer.color, layer.color)
      b.triangleFacing(previous[i], ring[next], previous[next], out, upper, layer.color, upper)
    }
    previous = ring
  })
  const tip = new Vector3((random() - 0.5) * 0.3, -2.9 * depth, (random() - 0.5) * 0.3)
  for (let i = 0; i < SIDES; i++) {
    const next = (i + 1) % SIDES
    const out = new Vector3().addVectors(previous[i], previous[next]).setY(0).normalize()
    b.triangleFacing(previous[i], tip, previous[next], out, EARTH[5])
  }

  const stones = rocks(b, radius, plants, heightAt, random, biome === 'neve')
  roots(b, top[rings - 1], depth, seed)
  return { geometry: b.build(), heightAt, rocks: stones, rim: top[rings - 1].map((p) => p.clone()) }
}

const SNOW_TOP = new Color('#f6f9fc')
const ROOT = [new Color('#4a3122'), new Color('#6b4a32'), new Color('#8a6646')]

/**
 * Raízes penduradas embaixo da ilha: saem da terra logo abaixo do lábio de grama, descem
 * tortas e afinando, e somem no papel junto com a terra (o shader dissolve tudo lá embaixo).
 * Sorteio próprio (não mexe na sequência das pedras e do relevo).
 */
function roots(b: MeshBuilder, rim: Vector3[], depth: number, seed: number) {
  const random = rng(seed + 97)
  const count = 5 + Math.floor(rim.length / 5)
  for (let n = 0; n < count; n++) {
    const i = Math.floor(random() * rim.length)
    const p = rim[i].clone().lerp(rim[(i + 1) % rim.length], random())
    const out = new Vector3(p.x, 0, p.z).normalize()
    const side = new Vector3(-out.z, 0, out.x)
    const start = new Vector3(p.x * 0.95, -0.3, p.z * 0.95)
    const length = depth * (0.45 + random() * 0.7)
    const points: Vector3[] = []
    const steps = 6
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      // sai um pouco pra fora, depois cai quase reto, balançando de lado
      points.push(
        start
          .clone()
          .addScaledVector(out, 0.1 * Math.sin(t * Math.PI * 0.6) + (random() - 0.5) * 0.03)
          .addScaledVector(side, Math.sin(t * 5 + n) * 0.04)
          .setY(start.y - length * t),
      )
    }
    const thick = 0.024 + random() * 0.016
    rootTube(b, points, (f) => thick * (1 - f * 0.8), (f) => ROOT[f < 0.3 ? 0 : f < 0.7 ? 1 : 2])
  }
}

/**
 * Tubinho de 5 lados com as faces sempre viradas pra fora (o material da ilha só desenha a
 * frente; o `tube` das árvores conta com o material de dois lados).
 */
function rootTube(b: MeshBuilder, points: Vector3[], radiusAt: (f: number) => number, colorAt: (f: number) => Color) {
  const sides = 5
  const rings = points.map((p, j) => {
    const f = j / (points.length - 1)
    const r = radiusAt(f)
    return Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * TAU + j * 0.5
      return new Vector3(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r)
    })
  })
  for (let j = 0; j < rings.length - 1; j++) {
    const axis = points[j].clone().lerp(points[j + 1], 0.5)
    const [c0, c1] = [colorAt(j / (rings.length - 1)), colorAt((j + 1) / (rings.length - 1))]
    for (let i = 0; i < sides; i++) {
      const n = (i + 1) % sides
      const [a, c, d, e] = [rings[j][i], rings[j][n], rings[j + 1][i], rings[j + 1][n]]
      const out = a.clone().add(e).multiplyScalar(0.5).sub(axis)
      b.triangleFacing(a, c, e, out, c0, c0, c1)
      b.triangleFacing(a, e, d, out, c0, c1, c1)
    }
  }
}

/** Algumas pedras perto da borda, longe das plantas (na neve, com neve em cima). */
function rocks(b: MeshBuilder, radius: number, plants: Spot[], heightAt: IslandShape['heightAt'], random: () => number, snowy: boolean) {
  const placed: IslandShape['rocks'] = []
  const ico = new IcosahedronGeometry(1, 0)
  const pos = ico.getAttribute('position')
  const count = 3 + Math.floor(radius / 2)
  for (let n = 0; n < count; n++) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const angle = random() * TAU
      const r = radius * (0.7 + random() * 0.18)
      const x = Math.cos(angle) * r
      const z = Math.sin(angle) * r
      if (plants.some((p) => Math.hypot(p.position_x - x, p.position_z - z) < 0.6)) continue
      const size = 0.12 + random() * 0.16
      const base = new Vector3(x, heightAt(x, z) + size * 0.2, z)
      // o mesmo ponto sempre ganha o mesmo deslocamento: as faces continuam emendadas
      const bumps = new Map<string, number>()
      const vertex = (i: number) => {
        const v = new Vector3().fromBufferAttribute(pos, i)
        const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`
        if (!bumps.has(key)) bumps.set(key, 0.8 + random() * 0.4)
        return v.multiplyScalar(size * bumps.get(key)!).multiply(new Vector3(1, 0.7, 1)).add(base)
      }
      for (let t = 0; t < pos.count; t += 3) {
        const [a, c, d] = [vertex(t), vertex(t + 1), vertex(t + 2)]
        const facing = new Vector3().addVectors(a, c).add(d).divideScalar(3).sub(base)
        const y = (a.y + c.y + d.y) / 3
        const color = snowy && y > base.y + size * 0.22 ? SNOW_TOP : ROCK[y > base.y + size * 0.1 ? 1 : 0]
        b.triangleFacing(a, c, d, facing, color)
      }
      placed.push({ x, z, size })
      break
    }
  }
  ico.dispose()
  return placed
}
