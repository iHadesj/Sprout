// O entalhe da árvore velha: um coração onde a casca foi tirada, com "E + F" cortado a canivete
// na madeira clara que apareceu. São duas imagens feitas do mesmo relevo:
// - a cor: madeira clara com veios, o fundo escuro dos cortes, a borda da casca machucada;
// - o relevo (normal map): diz pra que lado cada pedacinho da superfície aponta. É ele que faz a
//   luz do sol acender um lado do corte e sombrear o outro, em vez de uma sombra pintada.
//
// Antes eram traços marrons finos em cima da casca marrom: de longe, sumiam. A madeira clara
// contrasta com a casca, e as letras escuras contrastam com a madeira.
//
// A conta toda é em cima de distâncias ("a quantos pixels estou do traço mais perto?"), sem
// canvas: dá pra testar no Vitest. O que está fora do coração é transparente.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, SRGBColorSpace, type ColorSpace } from 'three'
import { clamp, lerp, rng, smooth } from './random'

/** O desenho é pensado num quadrado de 512; a imagem pode ter outro tamanho. */
const UNIT = 512

type Point = [number, number]
interface Stroke {
  points: Point[]
  /** meia largura do corte, no começo e no fim (o canivete entra fundo e sai raso) */
  width: [number, number]
}

const bezier = (a: Point, b: Point, c: Point, d: Point, n: number): Point[] =>
  Array.from({ length: n }, (_, i) => {
    const t = i / n
    const u = 1 - t
    return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]) as Point
  })

/** Encolhe em volta do meio: sobra casca dos lados, senão parece uma placa pendurada no tronco. */
const smaller = (points: Point[]): Point[] => points.map(([x, y]) => [256 + (x - 256) * 0.87, 256 + (y - 256) * 0.87])

/** O contorno do coração, fechado. */
function heartOutline(): Point[] {
  return smaller([
    ...bezier([256, 128], [226, 34], [40, 36], [42, 196], 18),
    ...bezier([42, 196], [46, 316], [182, 384], [256, 482], 18),
    ...bezier([256, 482], [330, 384], [466, 316], [470, 196], 18),
    ...bezier([470, 196], [472, 36], [286, 34], [256, 128], 18),
  ])
}

/** Letras em cortes retos (canivete não faz curva bonita), cada um passando um tico do outro. */
const LETTERS: [Point, Point][] = [
  // E
  [[118, 146], [121, 318]],
  [[112, 153], [201, 147]],
  [[118, 229], [184, 225]],
  [[113, 311], [204, 315]],
  // +
  [[226, 233], [288, 230]],
  [[256, 201], [258, 264]],
  // F
  [[318, 144], [321, 324]],
  [[312, 152], [402, 145]],
  [[318, 229], [382, 225]],
]

function letterStrokes(): Stroke[] {
  const random = rng(2026)
  const wobble = () => (random() - 0.5) * 5
  return LETTERS.map(([a, b]) => {
    const [p, q]: Point[] = [[a[0] + wobble(), a[1] + wobble()], [b[0] + wobble(), b[1] + wobble()]]
    // o meio do corte foge um tico da reta: mão humana
    const middle: Point = [(p[0] + q[0]) / 2 + wobble() * 0.6, (p[1] + q[1]) / 2 + wobble() * 0.6]
    return { points: smaller([p, middle, q]), width: [13, 9] }
  })
}

/** Ruído suave de -1 a 1, esticado: `sx` e `sy` = tamanho das manchas em cada direção. */
function noise(seed: number, sx: number, sy: number) {
  const random = rng(seed)
  const N = 64
  const grid = Float32Array.from({ length: N * N }, () => random() * 2 - 1)
  const at = (x: number, y: number) => grid[(((y % N) + N) % N) * N + (((x % N) + N) % N)]
  return (x: number, y: number) => {
    const [u, v] = [x / sx, y / sy]
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const [f, g] = [smooth(0, 1, u - i), smooth(0, 1, v - j)]
    return lerp(lerp(at(i, j), at(i + 1, j), f), lerp(at(i, j + 1), at(i + 1, j + 1), f), g)
  }
}

export interface CarvingField {
  size: number
  /** distância com sinal até a borda do coração, em unidades do desenho: negativa dentro */
  edge: Float32Array
  /** 0 = superfície da madeira, 1 = fundo do corte da letra */
  cut: Float32Array
  /** altura da superfície, em unidades do desenho (0 = casca em volta) */
  height: Float32Array
}

/** O relevo do entalhe. Cada traço só visita os pixels perto dele, então é rápido. */
export function carvingField(size = 512): CarvingField {
  const scale = size / UNIT
  const total = size * size
  const near = new Float32Array(total).fill(1e3)
  const cut = new Float32Array(total)

  /** Pra cada pixel a menos de `reach` do segmento: distância e posição (0 a 1) ao longo dele. */
  const around = (a: Point, b: Point, reach: number, visit: (index: number, distance: number, k: number) => void) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const lengthSq = dx * dx + dy * dy || 1
    const range = (p: number, q: number) => [Math.max(0, Math.floor((Math.min(p, q) - reach) * scale)), Math.min(size - 1, Math.ceil((Math.max(p, q) + reach) * scale))]
    const [x0, x1] = range(a[0], b[0])
    const [y0, y1] = range(a[1], b[1])
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const [px, py] = [(i + 0.5) / scale - a[0], (j + 0.5) / scale - a[1]]
        const k = clamp((px * dx + py * dy) / lengthSq, 0, 1)
        const d = Math.hypot(px - dx * k, py - dy * k)
        if (d < reach) visit(j * size + i, d, k)
      }
    }
  }

  const outline = heartOutline()
  outline.forEach((a, n) => around(a, outline[(n + 1) % outline.length], 60, (index, d) => void (near[index] = Math.min(near[index], d))))

  // dentro ou fora: quantas vezes o contorno cruza a linha do pixel até a esquerda
  const edge = new Float32Array(total)
  for (let j = 0; j < size; j++) {
    const y = (j + 0.5) / scale
    const crossings: number[] = []
    outline.forEach((a, n) => {
      const b = outline[(n + 1) % outline.length]
      if (a[1] > y !== b[1] > y) crossings.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
    })
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) / scale
      const inside = crossings.filter((c) => c < x).length % 2 === 1
      edge[j * size + i] = (inside ? -1 : 1) * near[j * size + i]
    }
  }

  // letras: corte em V, com a parede íngreme e o fundo estreito
  for (const { points, width } of letterStrokes()) {
    for (let n = 0; n < points.length - 1; n++) {
      around(points[n], points[n + 1], width[0] + 2, (index, d, k) => {
        const half = lerp(width[0], width[1], (n + k) / (points.length - 1))
        cut[index] = Math.max(cut[index], clamp(1 - d / half, 0, 1))
      })
    }
  }

  // a borda não é lisa: a casca saiu em lascas
  const chips = noise(5, 13, 17)
  const chipsFine = noise(6, 5, 6)
  const fiber = noise(8, 3.2, 70)
  const height = new Float32Array(total)
  for (let index = 0; index < total; index++) {
    const x = (index % size) / scale
    const y = Math.floor(index / size) / scale
    edge[index] += 2.6 * chips(x, y) + 1.2 * chipsFine(x, y)
    const e = edge[index]
    // de fora pra dentro: a casca incha na cicatriz, cai num degrau e chega na madeira
    const lip = 7 * smooth(26, 7, e) * smooth(-5, 3, e)
    const wood = -11 * smooth(2, -9, e) + 0.55 * fiber(x, y) * smooth(-6, -14, e)
    height[index] = lip + wood - 16 * Math.min(1, cut[index] * 1.2) * smooth(-2, -10, e)
  }
  return { size, edge, cut, height }
}

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]

const WOOD = rgb('#dfba85')
const WOOD_LIGHT = rgb('#f0d6a8')
const WOOD_AGED = rgb('#a87a4c')
const GROOVE = rgb('#321a0c')
const GROOVE_WALL = rgb('#8f5a30')
const BARK_LIP = rgb('#6d4a33')
const BARK_DARK = rgb('#2b1a10')

/** Pinta a cor (RGBA) e o relevo (normal map) a partir do campo. A linha 0 é a de cima. */
export function paintCarving({ size, edge, cut, height }: CarvingField): { color: Uint8Array; normal: Uint8Array } {
  const color = new Uint8Array(size * size * 4)
  const normal = new Uint8Array(size * size * 4)
  const scale = size / UNIT
  const grain = noise(12, 4, 90)
  const grainWide = noise(13, 17, 150)
  const stain = noise(14, 60, 75)
  const at = (i: number, j: number) => height[clamp(j, 0, size - 1) * size + clamp(i, 0, size - 1)]

  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const index = j * size + i
      const e = edge[index]
      const [x, y] = [i / scale, j / scale]
      let c = mix(WOOD, WOOD_LIGHT, clamp(0.45 + 0.5 * grainWide(x, y), 0, 1))
      c = mix(c, WOOD_AGED, clamp(0.3 * Math.max(0, grain(x, y)) + 0.22 * Math.max(0, stain(x, y)), 0, 1))
      // a madeira escurece perto da casca, onde a seiva secou
      c = mix(c, WOOD_AGED, 0.75 * smooth(-26, -6, e))
      // o corte: parede marrom e fundo quase preto
      const deep = cut[index]
      c = mix(c, GROOVE_WALL, smooth(0.02, 0.2, deep))
      c = mix(c, GROOVE, smooth(0.24, 0.6, deep))
      // o degrau e a cicatriz da casca
      c = mix(c, BARK_DARK, smooth(-8, -2, e))
      c = mix(c, BARK_LIP, smooth(0, 7, e))
      const alpha = smooth(27, 13, e)
      color.set([c[0], c[1], c[2], alpha * 255], index * 4)

      // inclinação da superfície -> direção em que ela aponta (x pra direita, y pra cima)
      const sx = ((at(i + 1, j) - at(i - 1, j)) * scale) / 2
      const sy = ((at(i, j + 1) - at(i, j - 1)) * scale) / 2
      const length = Math.hypot(sx, sy, 1)
      normal.set([(-sx / length) * 127.5 + 127.5, (sy / length) * 127.5 + 127.5, (1 / length) * 127.5 + 127.5, 255], index * 4)
    }
  }
  return { color, normal }
}

/** De cabeça pra baixo: a imagem começa em cima e a textura do WebGL começa embaixo. */
function flipped(data: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(data.length)
  const row = size * 4
  for (let j = 0; j < size; j++) out.set(data.subarray(j * row, (j + 1) * row), (size - 1 - j) * row)
  return out
}

function texture(data: Uint8Array, size: number, colorSpace: ColorSpace): DataTexture {
  const t = new DataTexture(flipped(data, size), size, size)
  t.colorSpace = colorSpace
  t.magFilter = LinearFilter
  // de longe usa versões menores da imagem: o entalhe não cintila quando a ilha gira
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** As duas imagens do entalhe, prontas pro material. */
export function carvingTextures(): { map: DataTexture; normalMap: DataTexture } {
  const field = carvingField()
  const { color, normal } = paintCarving(field)
  return { map: texture(color, field.size, SRGBColorSpace), normalMap: texture(normal, field.size, NoColorSpace) }
}
