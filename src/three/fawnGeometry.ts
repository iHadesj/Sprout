// O corpo do cervinho filhote da surpresa (ver src/three/Fawn.tsx), no mesmo estilo facetado das
// árvores. Proporções de filhote de verdade: pernas compridas, cabeça e orelhas grandes,
// pintinhas brancas no lombo, barriga clara, rabo branco por baixo.
//
// Como a forma nasce: em vez de encaixar tubos, o volume é descrito por massas (costelas,
// garupa, coxas, ombros, pescoço) fundidas umas nas outras (`Shape`, uma função de distância).
// Os anéis da malha são lançados de dentro pra fora até achar a superfície, então o músculo
// aparece onde a massa está e uma parte vira a outra sem degrau.
//
// Tudo sai numa geometria só, com os pesos de cada ponto pros ossos do fawnSkeleton.ts.
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, IcosahedronGeometry, Matrix4, Vector3 } from 'three'
import { RIG } from './fawnMotion'
import { boneIndex, buildBones, type BoneName } from './fawnSkeleton'
import { MeshBuilder } from './meshBuilder'
import { clamp, hashString, lerp, rng, smooth } from './random'
import { gem, ramp, tube } from './treeGeometry'

const TAU = Math.PI * 2
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)

const hex = (...colors: string[]) => colors.map((c) => new Color(c))
const [DORSAL, COAT, FLANK, TAN, CREAM, WHITE] = hex('#7a4826', '#b06c3c', '#c4854f', '#dcae7c', '#f6e0b8', '#fff9ec')
const [NOSE, HOOF, HOOF_LIGHT, EAR_IN, EYE, IRIS, EYE_SHINE, LASH] = hex('#2a1c17', '#2b1d17', '#4d382c', '#eebba8', '#120b09', '#4a2a18', '#ffffff', '#3a2318')
const [HORN_DARK, HORN, HORN_TIP] = hex('#6b4129', '#b98a5b', '#f6e3bd')
const [RED_DEEP, RED, RED_LIGHT, GOLD_DEEP, GOLD, GOLD_LIGHT] = hex('#8e1f30', '#cc3440', '#e8605c', '#a06c22', '#eeb646', '#ffe9a8')

// ---------- massas ----------

/** Distância até a superfície: negativa dentro, positiva fora. */
type Shape = (p: Vector3) => number

const ellipsoid = (x: number, y: number, z: number, rx: number, ry: number, rz: number): Shape => (p) => {
  const [dx, dy, dz] = [(p.x - x) / rx, (p.y - y) / ry, (p.z - z) / rz]
  const k = Math.hypot(dx, dy, dz)
  return k < 1e-6 ? -Math.min(rx, ry, rz) : (k * (k - 1)) / Math.hypot(dx / rx, dy / ry, dz / rz)
}

/** Cápsula que afina de `r0` a `r1`. */
const taper = (a: Vector3, b: Vector3, r0: number, r1: number): Shape => {
  const ab = b.clone().sub(a)
  return (p) => {
    const k = clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1)
    return p.distanceTo(a.clone().addScaledVector(ab, k)) - lerp(r0, r1, k)
  }
}

/** Funde as massas: onde duas se encontram, a superfície faz uma curva de raio ~`k`. */
const blend = (k: number, ...shapes: Shape[]): Shape => (p) =>
  shapes.map((s) => s(p)).reduce((a, b) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k
    return Math.min(a, b) - (h * h * k) / 4
  })

const both = (make: (side: number) => Shape): Shape[] => [make(1), make(-1)]

/**
 * Anda de `from` na direção `dir` até sair da massa. Passo curto e fixo e depois bisseção: a
 * distância de um elipsoide é só aproximada perto do centro dele, e confiar nela pra dar passos
 * grandes atravessava a superfície (aparecia um degrau em volta das costelas).
 */
function cast(shape: Shape, from: Vector3, dir: Vector3, far = 0.14): Vector3 {
  const at = (k: number) => from.clone().addScaledVector(dir, k)
  const STEP = 0.004
  let outside = STEP
  while (outside < far && shape(at(outside)) < 0) outside += STEP
  let inside = outside - STEP
  for (let i = 0; i < 12; i++) {
    const middle = (inside + outside) / 2
    if (shape(at(middle)) < 0) inside = middle
    else outside = middle
  }
  return at((inside + outside) / 2)
}

/** O pescoço na pose de desenho: os pontos das três juntas e da base da cabeça. */
const JOINTS = (() => {
  const { y, z, bone, split } = RIG.neck
  const points = [new Vector3(0, y, z)]
  let angle = 0
  for (const share of split) {
    angle += 0.5 * share
    points.push(points[points.length - 1].clone().add(new Vector3(0, Math.cos(angle) * bone, Math.sin(angle) * bone)))
  }
  return points
})()
const HEAD_AT = JOINTS[3]

const HAUNCH = { x: 0.03, y: 0.226, z: -0.108, rx: 0.028, ry: 0.058, rz: 0.05 }
const SHOULDER = { x: 0.031, y: 0.232, z: 0.098, rx: 0.02, ry: 0.052, rz: 0.044 }

const BODY = blend(
  0.032,
  ellipsoid(0, 0.236, 0.056, 0.045, 0.058, 0.092), // costelas
  ellipsoid(0, 0.245, -0.035, 0.04, 0.045, 0.1), // lombo e barriga (a cintura sobe pra trás)
  ellipsoid(0, 0.25, -0.116, 0.042, 0.05, 0.056), // garupa
  ellipsoid(0, 0.226, 0.13, 0.027, 0.038, 0.034), // peito
  ellipsoid(0, 0.263, 0.068, 0.024, 0.034, 0.088), // cernelha
  ...both((s) => ellipsoid(s * HAUNCH.x, HAUNCH.y, HAUNCH.z, HAUNCH.rx, HAUNCH.ry, HAUNCH.rz)),
  ...both((s) => ellipsoid(s * SHOULDER.x, SHOULDER.y, SHOULDER.z, SHOULDER.rx, SHOULDER.ry, SHOULDER.rz)),
  taper(new Vector3(0, 0.252, 0.112), JOINTS[2], 0.038, 0.0265),
  taper(JOINTS[2], JOINTS[3].clone().add(new Vector3(0, 0.03, 0.004)), 0.0265, 0.0225),
)

const HEAD = blend(
  0.018,
  ellipsoid(0, 0.043, 0.002, 0.0405, 0.0405, 0.045), // crânio redondo: carinha de filhote
  ...both((s) => ellipsoid(s * 0.024, 0.049, 0.03, 0.015, 0.0135, 0.021)), // arcada em cima do olho
  ...both((s) => ellipsoid(s * 0.017, 0.026, 0.018, 0.02, 0.0225, 0.034)), // bochecha
  taper(new Vector3(0, 0.032, 0.04), new Vector3(0, 0.0205, 0.0885), 0.0255, 0.0155), // focinho
  taper(new Vector3(0, 0.014, 0.016), new Vector3(0, 0.0085, 0.079), 0.015, 0.0095), // queixo
)

// ---------- pesos ----------

type Weights = [BoneName, number][]

/** Quanto o ponto pertence a uma massa lateral (coxa, ombro), de 0 a `most`. */
const grip = (p: Vector3, m: typeof HAUNCH, most: number) => {
  const d = Math.hypot((Math.abs(p.x) - m.x) / m.rx, (p.y - m.y) / m.ry, (p.z - m.z) / m.rz)
  return most * (1 - smooth(0.75, 1.7, d)) * smooth(0.004, 0.026, Math.abs(p.x)) * (1 - smooth(m.y + m.ry * 0.25, m.y + m.ry * 1.05, p.y))
}

/** Pele do tronco e do pescoço: coluna, costelas, cada gomo do pescoço, e um tanto do músculo da perna. */
function bodyWeights(p: Vector3): Weights {
  const list: Weights = []
  const front = smooth(-0.085, 0.07, p.z)
  // em que altura do pescoço o ponto está (0 = primeira junta, 3 = cabeça)
  const up = new Vector3().subVectors(JOINTS[3], JOINTS[0]).normalize()
  const behind = Math.max(0, 0.128 - p.z) * 22 * (1 - smooth(0.3, 0.33, p.y))
  const along = p.clone().sub(JOINTS[0]).dot(up) / RIG.neck.bone - behind
  const past = [0, 1, 2, 3].map((j) => smooth(j - (j === 0 ? 0.75 : 0.6), j + (j === 0 ? 0.75 : 0.6), along))
  const trunk = 1 - past[0]
  const ribs = 0.92 * smooth(-0.1, -0.02, p.z) * (1 - smooth(0.085, 0.13, p.z)) * smooth(0.3, 0.27, p.y)
  const side = p.x >= 0 ? 0 : 1
  const thigh = grip(p, HAUNCH, 0.62)
  const arm = grip(p, SHOULDER, 0.5)
  const rest = trunk * (1 - thigh - arm)
  list.push(['pelvis', rest * (1 - front)], ['chest', rest * front * (1 - ribs)], ['ribs', rest * front * ribs])
  list.push([`upper${side + 2}` as BoneName, trunk * thigh], [`upper${side}` as BoneName, trunk * arm])
  list.push(['neck1', past[0] - past[1]], ['neck2', past[1] - past[2]], ['neck3', past[2] - past[3]], ['head', past[3]])
  return list
}

const only = (bone: BoneName) => (): Weights => [[bone, 1]]

/** Uma parte pronta: a malha, onde ela é desenhada e que ossos ela segue. */
interface Part {
  mesh: MeshBuilder
  /** osso em cujas coordenadas a parte foi desenhada (sem isso, já está no lugar) */
  at?: BoneName
  /** pesos de um ponto, já no lugar */
  weights: (p: Vector3) => Weights
}

/** Junta as partes numa geometria só, com os quatro ossos mais fortes de cada ponto. */
function assemble(parts: Part[]): BufferGeometry {
  const { bone } = buildBones()
  const built = parts.map((part) => ({ part, geometry: part.mesh.build() }))
  const total = built.reduce((n, { geometry }) => n + geometry.getAttribute('position').count, 0)
  const out = new BufferGeometry()
  const index = new Uint16Array(total * 4)
  const weight = new Float32Array(total * 4)
  const arrays = { position: new Float32Array(total * 3), color: new Float32Array(total * 3), bary: new Float32Array(total * 3), leafy: new Float32Array(total) }
  const p = new Vector3()
  const place = new Matrix4()
  let offset = 0
  for (const { part, geometry } of built) {
    if (part.at) geometry.applyMatrix4(place.copy(bone[part.at].matrixWorld))
    const position = geometry.getAttribute('position') as BufferAttribute
    for (const [name, array] of Object.entries(arrays)) array.set(geometry.getAttribute(name).array, offset * geometry.getAttribute(name).itemSize)
    for (let i = 0; i < position.count; i++) {
      const strongest = part.weights(p.fromBufferAttribute(position, i)).filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4)
      const sum = strongest.reduce((s, [, w]) => s + w, 0)
      strongest.forEach(([name, w], k) => {
        index[(offset + i) * 4 + k] = boneIndex(name)
        weight[(offset + i) * 4 + k] = w / sum
      })
    }
    offset += position.count
    geometry.dispose()
  }
  out.setAttribute('position', new BufferAttribute(arrays.position, 3))
  out.setAttribute('color', new BufferAttribute(arrays.color, 3))
  out.setAttribute('bary', new BufferAttribute(arrays.bary, 3))
  out.setAttribute('leafy', new BufferAttribute(arrays.leafy, 1))
  out.setAttribute('skinIndex', new BufferAttribute(index, 4))
  out.setAttribute('skinWeight', new BufferAttribute(weight, 4))
  out.computeVertexNormals()
  out.computeBoundingSphere()
  return out
}

// ---------- pele entre anéis ----------

/** Anel de pontos em volta de um centro: começa em +v e gira pra +x. O último ponto repete o primeiro. */
function ring(v: Vector3, sides: number, hit: (dir: Vector3, a: number) => Vector3, row = 0): Vector3[] {
  const points = Array.from({ length: sides }, (_, i) => {
    const a = ((i + (row % 2) / 2) / sides) * TAU
    return hit(new Vector3().addScaledVector(X, Math.sin(a)).addScaledVector(v, Math.cos(a)), a)
  })
  return [...points, points[0].clone()]
}

/** Anel elíptico, com raio diferente pra frente (+v) e pra trás. */
const oval = (center: Vector3, v: Vector3, rx: number, front: number, back: number, sides: number, row = 0) =>
  ring(v, sides, (_, a) => center.clone().addScaledVector(X, Math.sin(a) * rx).addScaledVector(v, Math.cos(a) * (Math.cos(a) > 0 ? front : back)), row)

/**
 * `colorAt(linha, t, ponto)`: t = 0 onde o anel começa (+v), 1 do lado oposto. Os anéis ímpares
 * vêm girados meio passo (`row` no `ring`): as facetas viram triângulos encaixados, e não uma
 * grade de quadradinhos.
 */
function skin(b: MeshBuilder, rings: Vector3[][], colorAt: (row: number, t: number, p: Vector3) => Color, caps: [Vector3 | null, Vector3 | null] = [null, null]) {
  const sides = rings[0].length - 1
  const colors = rings.map((points, row) => points.map((p, col) => colorAt(row, (1 - Math.cos(((col + (row % 2) / 2) / sides) * TAU)) / 2, p)))
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < sides; i++) {
      const [a, e, c, d] = [[j, i], [j, i + 1], [j + 1, i], [j + 1, i + 1]]
      for (const face of j % 2 === 0 ? [[a, e, c], [e, d, c]] : [[a, e, d], [a, d, c]]) {
        const [p, q, r] = face.map(([row, col]) => rings[row][col])
        const [cp, cq, cr] = face.map(([row, col]) => colors[row][col])
        b.triangle(p, q, r, cp, cq, cr)
      }
    }
  }
  for (const [cap, row] of [[caps[0], 0], [caps[1], rings.length - 1]] as const) {
    if (!cap) continue
    const color = colorAt(row, 0.5, cap)
    b.fan(cap, rings[row], color, color, 0, false)
  }
}

// ---------- tronco e pescoço ----------

// centro (altura, z) e direção do anel: 1 = em pé pro lado do nariz, 0 = deitado. Do rabo ao
// peito eles são paralelos; na base do pescoço abrem em leque e sobem até a nuca.
const TRUNK = [
  [0.249, -0.168, 1.5708],
  [0.247, -0.158, 1.5708],
  [0.243, -0.14, 1.5708],
  [0.24, -0.118, 1.5708],
  [0.239, -0.094, 1.5708],
  [0.24, -0.068, 1.5708],
  [0.242, -0.04, 1.5708],
  [0.241, -0.012, 1.5708],
  [0.239, 0.016, 1.5708],
  [0.237, 0.044, 1.5708],
  [0.237, 0.07, 1.53],
  [0.239, 0.092, 1.42],
  [0.244, 0.109, 1.24],
  [0.254, 0.121, 1.02],
  [0.268, 0.129, 0.8],
  [0.285, 0.1345, 0.6],
  [0.301, 0.1395, 0.46],
  [0.317, 0.1465, 0.42],
  [0.333, 0.1535, 0.4],
  [0.349, 0.1605, 0.36],
  [0.366, 0.1665, 0.28],
  [0.385, 0.1705, 0.2],
  [0.402, 0.173, 0.15],
]
const NECK_ROW = 14

function trunk(): MeshBuilder {
  const random = rng(hashString('cervinho'))
  const b = new MeshBuilder(random, 0.04)
  const rings = TRUNK.map(([y, z, angle], row) => {
    const center = new Vector3(0, y, z)
    const up = new Vector3(0, Math.sin(angle), -Math.cos(angle))
    return ring(up, 18, (dir) => cast(BODY, center, dir, 0.075), row)
  })
  const nape = rings.length - 1
  skin(
    b,
    rings,
    (row, t, p) => {
      if (row >= NECK_ROW) {
        // garganta clara (com a mancha branca embaixo do queixo) e nuca escura
        const throat = CREAM.clone().lerp(WHITE, smooth(0.32, 0.36, p.y) * 0.8)
        return ramp([DORSAL, COAT, COAT, COAT, FLANK, TAN, throat], t)
      }
      const coat = ramp([DORSAL, COAT, COAT, COAT, COAT, FLANK, FLANK, CREAM, CREAM], t)
      // atrás: o branco da garupa, embaixo do rabo
      coat.lerp(WHITE, smooth(-0.15, -0.168, p.z) * clamp((t - 0.28) * 2.4, 0, 1))
      // axila e virilha mais claras, peito com um tom de areia
      return coat.lerp(TAN, smooth(0.13, 0.155, p.z) * smooth(0.55, 0.9, t) * 0.5)
    },
    [cast(BODY, new Vector3(0, 0.249, -0.15), Z.clone().negate()), rings[nape][0].clone().add(rings[nape][9]).multiplyScalar(0.5).add(new Vector3(0, 0.02, 0.01))],
  )

  // pintinhas: três fileiras de cada lado do lombo, coladas na curva do corpo
  const spot = (z: number, angle: number, size: number) => {
    const y = 0.24
    const at = (dz: number, da: number, out: number) => {
      const dir = new Vector3(Math.sin(angle + da), Math.cos(angle + da), 0)
      return cast(BODY, new Vector3(0, y, z + dz), dir, 0.075).addScaledVector(dir, out)
    }
    const turn = random() * TAU
    const edge = Array.from({ length: 8 }, (_, i) => {
      const a = turn + (i / 7) * TAU
      return at(Math.cos(a) * size * 1.3, (Math.sin(a) * size) / 0.05, 0.0005)
    })
    b.fan(at(0, 0, 0.0018), edge, WHITE, CREAM.clone().lerp(WHITE, 0.6), 0, false)
  }
  for (const side of [1, -1]) {
    for (const [angle, count, from, to, size] of [
      [0.34, 10, -0.14, 0.1, 0.0052],
      [0.78, 9, -0.138, 0.09, 0.0062],
      [1.2, 7, -0.13, 0.066, 0.0056],
    ]) {
      for (let i = 0; i < count; i++) {
        const z = lerp(from, to, (i + 0.5) / count) + (random() - 0.5) * 0.012
        spot(z, side * (angle + (random() - 0.5) * 0.2), size * (0.75 + random() * 0.5))
      }
    }
  }
  return b
}

// ---------- pernas ----------

// distância desde o quadril, meia largura, meia profundidade pra frente e pra trás
type Section = [number, number, number, number]
const FRONT_LEG: Section[] = [
  [-0.03, 0.011, 0.014, 0.014],
  [-0.012, 0.018, 0.026, 0.026],
  [0.012, 0.0185, 0.0255, 0.027],
  [0.036, 0.0152, 0.019, 0.023], // braço
  [0.06, 0.0122, 0.0145, 0.0165],
  [0.084, 0.0102, 0.012, 0.0122],
  [0.1, 0.0108, 0.0134, 0.0112], // joelho: largo e chato na frente
  [0.112, 0.0104, 0.0122, 0.0112],
  [0.126, 0.0082, 0.0088, 0.0096], // canela fina
  [0.152, 0.0074, 0.008, 0.0088],
  [0.176, 0.0082, 0.0086, 0.0102],
  [0.187, 0.009, 0.0092, 0.0118], // tornozelo
]
const HIND_LEG: Section[] = [
  [-0.034, 0.012, 0.018, 0.018],
  [-0.014, 0.022, 0.042, 0.036],
  [0.01, 0.0245, 0.049, 0.036], // coxa, com o joelho de verdade na frente
  [0.034, 0.0205, 0.041, 0.028],
  [0.058, 0.0152, 0.0275, 0.0195],
  [0.08, 0.0114, 0.0172, 0.0142],
  [0.098, 0.0098, 0.0128, 0.0142],
  [0.111, 0.0102, 0.0122, 0.0168], // jarrete: a ponta do osso atrás
  [0.123, 0.0098, 0.0112, 0.0136],
  [0.138, 0.0082, 0.0092, 0.01],
  [0.165, 0.0076, 0.0084, 0.009],
  [0.192, 0.0084, 0.009, 0.0104],
  [0.205, 0.0092, 0.0096, 0.012], // tornozelo
]

function leg(i: number): Part[] {
  const pair = i < 2 ? RIG.front : RIG.hind
  const side = i % 2 === 0 ? 1 : -1
  const hindLeg = i >= 2
  const rest = hindLeg ? RIG.hindRest : { upper: 0, lower: 0 }
  const down = (angle: number) => new Vector3(0, -Math.cos(angle), -Math.sin(angle))
  const hip = new Vector3(side * pair.x, pair.y, pair.z)
  const knee = hip.clone().addScaledVector(down(rest.upper), pair.upper)
  const ankle = knee.clone().addScaledVector(down(rest.upper + rest.lower), pair.lower - RIG.hoof)
  const b = new MeshBuilder(rng(hashString(`cervinho:perna ${i}`)), 0.04)

  const rings = (hindLeg ? HIND_LEG : FRONT_LEG).map(([d, rx, front, back], row) => {
    const bend = smooth(pair.upper - 0.02, pair.upper + 0.02, d)
    const angle = rest.upper + rest.lower * bend
    const center = d < pair.upper ? hip.clone().addScaledVector(down(rest.upper), d) : knee.clone().addScaledVector(down(rest.upper + rest.lower), d - pair.upper)
    return { d, points: oval(center, new Vector3(0, -Math.sin(angle), Math.cos(angle)), rx, front, back, 9, row) }
  })
  // quartela: do tornozelo até a coroa do casco, inclinada pra frente
  const pastern = [
    [0.012, 0.0084, 0.0088, 0.0092, 0.003],
    [0.0185, 0.0098, 0.0098, 0.009, 0.0048],
  ].map(([below, rx, front, back, forward], k) => ({ d: 1, points: oval(ankle.clone().add(new Vector3(0, -below, forward)), Z, rx, front, back, 9, rings.length + k) }))
  const all = [...rings, ...pastern]
  skin(
    b,
    all.map((r) => r.points),
    (row, t) => {
      const { d } = all[row]
      const coat = COAT.clone().lerp(FLANK, smooth(0.03, 0.09, d)).lerp(TAN, smooth(0.1, 0.17, d) * 0.75)
      // atrás e por dentro é mais claro
      return coat.lerp(CREAM, smooth(0.55, 1, t) * smooth(0.02, 0.1, d) * 0.45)
    },
    [hip.clone().addScaledVector(down(rest.upper), -0.038), null],
  )
  // casco fendido: dois dedos, com a ponta pra frente e a sola reta
  for (const toe of [1, -1]) {
    const loop = (y: number, wide: number, front: number, back: number) => {
      const inner = 0.0009
      const at = (x: number, z: number) => new Vector3(ankle.x + toe * x, ankle.y - RIG.hoof + y, ankle.z + z)
      return [at(inner, back), at(wide * 0.7, back), at(wide, back * 0.2 + front * 0.3), at(wide * 0.72, front * 0.8), at(inner + 0.0012, front), at(inner, front * 0.4), at(inner, back)]
    }
    const rows = [loop(0.0105, 0.0096, 0.0125, -0.0048), loop(0.005, 0.0108, 0.0172, -0.0066), loop(0, 0.0112, 0.0205, -0.0072)]
    b.grid(rows, (row) => (row === 0 ? HOOF_LIGHT : HOOF).clone())
    for (const [row, y] of [[0, 0.0112], [2, 0]]) b.fan(new Vector3(ankle.x + toe * 0.005, ankle.y - RIG.hoof + y, ankle.z + 0.005), rows[row], HOOF, HOOF, 0, false)
    // o dedinho de trás, que não encosta no chão
    gem(b, new Vector3(ankle.x + toe * 0.0052, ankle.y - 0.0065, ankle.z - 0.0098), 0.0032, [HOOF, HOOF_LIGHT])
  }

  const upper = `upper${i}` as BoneName
  const lower = `lower${i}` as BoneName
  const hoof = `hoof${i}` as BoneName
  const weights = (p: Vector3): Weights => {
    const k = smooth(knee.y + 0.015, knee.y - 0.015, p.y)
    const h = smooth(ankle.y + 0.006, ankle.y - 0.008, p.y)
    return [[upper, 1 - k], [lower, k * (1 - h)], [hoof, k * h]]
  }
  return [{ mesh: b, weights }]
}

// ---------- cabeça ----------

// z e altura do centro de cada anel, da nuca ao focinho
const FACE_ROWS = [
  [-0.038, 0.043],
  [-0.028, 0.043],
  [-0.014, 0.042],
  [0.002, 0.04],
  [0.017, 0.038],
  [0.03, 0.036],
  [0.042, 0.032],
  [0.053, 0.027],
  [0.063, 0.0225],
  [0.073, 0.0195],
  [0.082, 0.0175],
  [0.0905, 0.0165],
  [0.0975, 0.0165],
]

/** Onde o olho encosta na cabeça, e pra onde ele olha. */
const eyeDirection = (side: number) => new Vector3(side, 0.1, 0.42).normalize()
const eyeAt = (side: number) => cast(HEAD, new Vector3(side * 0.006, 0.0405, 0.027), eyeDirection(side))
export const FACE = {
  /** centro do olho esquerdo (o direito é o espelho), um pouco afundado na cabeça */
  eye: eyeAt(1).addScaledVector(eyeDirection(1), -0.0045),
  eyeTurn: -Math.atan2(0.42, 1),
}

function head(): MeshBuilder {
  const b = new MeshBuilder(rng(hashString('cervinho:cabeça')), 0.035)
  const rings = FACE_ROWS.map(([z, y], row) => {
    const center = new Vector3(0, y, z)
    return ring(Y, 16, (dir) => cast(HEAD, center, dir, 0.06), row)
  })
  skin(
    b,
    rings,
    (row, t, p) => {
      const forehead = COAT.clone().lerp(DORSAL, 0.45 * smooth(0.02, -0.02, p.z))
      const face = ramp([forehead, COAT, COAT, FLANK, TAN, CREAM, WHITE], t)
      // o focinho clareia dos lados, com a risca escura em cima e um anel claro atrás do nariz
      face.lerp(TAN, smooth(0.045, 0.075, p.z) * smooth(0.08, 0.35, t) * 0.6)
      face.lerp(DORSAL, smooth(0.05, 0.08, p.z) * (1 - smooth(0.05, 0.3, t)) * 0.35)
      return row >= 11 ? face.lerp(WHITE, 0.55) : face
    },
    [new Vector3(0, 0.043, -0.0435), new Vector3(0, 0.0165, 0.1015)],
  )

  for (const side of [1, -1]) {
    // em volta do olho: pelo claro, e dentro dele a borda escura da pálpebra
    const out = eyeDirection(side)
    const up = Y.clone().addScaledVector(out, -out.y).normalize()
    const forward = new Vector3().crossVectors(up, out).multiplyScalar(side)
    const socket = (rf: number, ru: number, lift: number, inner: Color, outer: Color) => {
      const center = eyeAt(side)
      const edge = Array.from({ length: 13 }, (_, i) => {
        const a = (i / 12) * TAU
        // amêndoa: puxada pra frente (o canto da lágrima) e um tico pra trás
        const pull = Math.cos(a) > 0 ? 1 + 0.18 * Math.cos(a) ** 3 : 1
        const from = center.clone().addScaledVector(out, -0.012).addScaledVector(forward, Math.cos(a) * rf * pull).addScaledVector(up, Math.sin(a) * ru - Math.max(0, Math.cos(a)) * 0.0015)
        return cast(HEAD, from, out).addScaledVector(out, lift)
      })
      b.fan(center.clone().addScaledVector(out, lift + 0.0006), edge, inner, outer, 0, false)
    }
    socket(0.0218, 0.0196, 0.0006, CREAM, FLANK)
    socket(0.0172, 0.0154, 0.0014, LASH, LASH)

    // boca: uma linha escura do nariz até a bochecha, subindo no fim (o sorrisinho)
    const mouth = Array.from({ length: 7 }, (_, i) => {
      const z = lerp(0.093, 0.048, i / 6)
      const drop = lerp(0.35, 0.05, i / 6)
      const dir = new Vector3(side, -drop, 0).normalize()
      return cast(HEAD, new Vector3(0, lerp(0.0125, 0.0165, (i / 6) ** 2), z), dir, 0.05).addScaledVector(dir, 0.0004)
    })
    tube(b, mouth, (f) => 0.0011 * (1 - f * 0.6), 4, () => LASH.clone())
  }
  return b
}

/** Ponta do focinho: nariz escuro e úmido, com as narinas. */
function nosePad(): MeshBuilder {
  const b = new MeshBuilder(rng(5), 0.03)
  blob(b, new Vector3(0, 0.0225, 0.0975), new Vector3(0.0122, 0.0084, 0.009), 2, (h) => NOSE.clone().lerp(LASH, smooth(0.3, 1, h) * 0.9))
  for (const side of [1, -1]) blob(b, new Vector3(side * 0.0062, 0.0215, 0.1048), new Vector3(0.0024, 0.0018, 0.0016), 0, () => new Color('#0d0706'))
  return b
}

/** Bolota facetada: `colorAt(altura de -1 a 1)`. */
function blob(b: MeshBuilder, center: Vector3, size: Vector3, detail: number, colorAt: (h: number) => Color) {
  const ico = new IcosahedronGeometry(1, detail)
  const pos = ico.getAttribute('position')
  for (let i = 0; i < pos.count; i += 3) {
    const v = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(pos, i + k))
    const colors = v.map((p) => colorAt(p.y))
    v.forEach((p) => p.multiply(size).add(center))
    b.triangle(v[0], v[1], v[2], colors[0], colors[1], colors[2])
  }
  ico.dispose()
}

/** Olho: globo escuro com a íris castanha embaixo e dois brilhos. +x aponta pra fora da cabeça. */
function eye(): BufferGeometry {
  const b = new MeshBuilder(rng(7), 0)
  blob(b, new Vector3(), EYE_SIZE, 3, (h) => EYE.clone().lerp(IRIS, smooth(-0.1, -0.8, h)))
  const shine = (dir: Vector3, size: number) => {
    const at = dir.normalize().clone().multiply(EYE_SIZE).multiplyScalar(1.03)
    const side = new Vector3().crossVectors(Y, dir).normalize()
    const up = new Vector3().crossVectors(dir, side).normalize()
    const edge = Array.from({ length: 9 }, (_, i) => at.clone().addScaledVector(side, Math.cos((i / 8) * TAU) * size * 0.85).addScaledVector(up, Math.sin((i / 8) * TAU) * size))
    b.fan(at.clone().addScaledVector(dir, 0.0004), edge, EYE_SHINE, EYE_SHINE, 0, false)
  }
  shine(new Vector3(0.85, 0.46, 0.2), 0.0036)
  shine(new Vector3(0.88, -0.32, -0.3), 0.0016)
  return b.build()
}
export const EYE_SIZE = new Vector3(0.0092, 0.014, 0.0146)

/** Pálpebra: um quarto de casca, um tico maior que o olho, que gira de trás pra frente dele. */
function lid(): BufferGeometry {
  const b = new MeshBuilder(rng(11), 0.03)
  const rows = Array.from({ length: 6 }, (_, j) => {
    // do alto do olho até a borda da pálpebra
    const a = Math.PI * 0.5 + 0.7 - (j / 5) * 1.75
    return Array.from({ length: 9 }, (_, i) => {
      const z = -1 + (2 * i) / 8
      const r = Math.sqrt(Math.max(0, 1 - z * z))
      return new Vector3(Math.cos(a) * r, Math.sin(a) * r, z).multiplyScalar(1.09)
    })
  })
  b.grid(rows, (j) => (j >= 5 ? LASH : FLANK).clone())
  return b.build()
}

/** Folha curvada (orelha, rabo, tufo): sobe em +y a partir da base, com as bordas viradas pra +z. */
interface Petal {
  length: number
  width: (v: number) => number
  /** quanto as bordas sobem, na base e na ponta */
  cup: [number, number]
  lean: number
  offset: number
  rows: number
  cols: number
}
function petal(b: MeshBuilder, { length, width, cup, lean, offset, rows, cols }: Petal, colorAt: (v: number, edge: number) => Color) {
  const points = Array.from({ length: rows + 1 }, (_, j) => {
    const v = j / rows
    const w = width(v)
    return Array.from({ length: cols + 1 }, (_, i) => {
      const c = -1 + (2 * i) / cols
      return new Vector3(c * w, v * length, lerp(cup[0], cup[1], v) * c * c * w + lean * v * v + offset)
    })
  })
  b.grid(points, (j, i) => colorAt(j / rows, Math.abs(-1 + (2 * i) / cols)))
}

function ear(): MeshBuilder {
  const b = new MeshBuilder(rng(hashString('cervinho:orelha')), 0.035)
  const length = 0.1
  // estreita e enrolada na base, larga no meio, ponta fina
  const width = (v: number) => 0.0275 * Math.sin(Math.PI * clamp(0.13 + 0.87 * v ** 0.86, 0, 1)) ** 0.8
  const shape: Petal = { length, width, cup: [1.1, 0.25], lean: -0.012, offset: 0, rows: 8, cols: 6 }
  petal(b, shape, (v, edge) => COAT.clone().lerp(DORSAL, clamp(v * v * 0.9 + (edge > 0.9 ? 0.45 : 0), 0, 1)))
  // por dentro: rosado no meio, com o pelo claro saindo das bordas
  petal(b, { ...shape, length: length * 0.94, width: (v) => width(v) * 0.86, offset: 0.003 }, (v, edge) => EAR_IN.clone().lerp(CREAM, clamp(edge * 0.9 + v * 0.2, 0, 1)).lerp(DORSAL, 0.35 * (1 - smooth(0, 0.3, v)) * (1 - edge)))
  // o pé da orelha, que fecha o tubo na cabeça
  blob(b, new Vector3(0, -0.003, 0), new Vector3(0.0095, 0.0105, 0.0075), 1, () => COAT.clone())
  return b
}

const TAIL_LENGTH = 0.074
function tail(): MeshBuilder {
  const b = new MeshBuilder(rng(hashString('cervinho:rabo')), 0.035)
  const width = (v: number) => 0.0185 * Math.sin(Math.PI * (0.26 + 0.74 * v)) ** 0.75
  const shape: Petal = { length: TAIL_LENGTH * 0.95, width, cup: [-0.75, -0.35], lean: 0.004, offset: 0.003, rows: 7, cols: 4 }
  // em cima, a cor do pelo; embaixo, branco (um pouco mais largo: a franja branca aparece)
  petal(b, shape, (v, edge) => COAT.clone().lerp(DORSAL, v * 0.6).lerp(WHITE, edge > 0.9 ? 0.7 : 0))
  petal(b, { ...shape, length: TAIL_LENGTH, width: (v) => width(v) * 1.14, offset: -0.002 }, () => WHITE.clone())
  return b
}

/** Tufos de pelo virados pra baixo, em volta do pescoço ou do peito. */
function tufts(b: MeshBuilder, rows: { row: number; from: number; to: number; count: number; length: number }[], seed: string, colors: Color[]) {
  const random = rng(hashString(seed))
  for (const { row, from, to, count, length } of rows) {
    const i = Math.floor(row)
    const [y, z, angle] = TRUNK[i].map((v, n) => lerp(v, TRUNK[Math.min(i + 1, TRUNK.length - 1)][n], row - i))
    const center = new Vector3(0, y, z)
    const v = new Vector3(0, Math.sin(angle), -Math.cos(angle))
    const down = new Vector3(0, -Math.cos(angle), -Math.sin(angle)).lerp(new Vector3(0, -1, 0), 0.5).normalize()
    for (let k = 0; k < count; k++) {
      const a = lerp(from, to, (k + 0.5) / count) + (random() - 0.5) * 0.12
      const dir = new Vector3(Math.sin(a), 0, 0).addScaledVector(v, Math.cos(a))
      const across = new Vector3().crossVectors(dir, down).normalize()
      const root = cast(BODY, center, dir, 0.075)
      const long = length * (0.8 + random() * 0.4)
      const wide = long * 0.27
      const mid = root.clone().addScaledVector(down, long * 0.45).addScaledVector(dir, long * 0.24)
      const tip = root.clone().addScaledVector(down, long).addScaledVector(dir, long * 0.16).addScaledVector(across, (random() - 0.5) * long * 0.3)
      const color = ramp(colors, random())
      const light = color.clone().lerp(WHITE, 0.4)
      const [l, r] = [mid.clone().addScaledVector(across, wide), mid.clone().addScaledVector(across, -wide)]
      const [bl, br] = [root.clone().addScaledVector(across, wide * 0.8).addScaledVector(dir, -0.002), root.clone().addScaledVector(across, -wide * 0.8).addScaledVector(dir, -0.002)]
      const ridge = mid.clone().addScaledVector(dir, long * 0.1)
      for (const [p0, p1] of [[bl, l], [l, tip], [tip, r], [r, br], [br, bl]]) b.triangle(p0, p1, ridge, color, p1 === tip || p0 === tip ? light : color, color)
    }
  }
}

// ---------- natal ----------

/** Gola de inverno: a juba clara que rena cria no frio, do meio do pescoço até o peito. */
function winterRuff(): MeshBuilder {
  const b = new MeshBuilder(rng(29), 0.025)
  const wide = { from: Math.PI * 0.42, to: Math.PI * 1.58 }
  tufts(
    b,
    [
      { row: 11.6, ...wide, count: 17, length: 0.036 },
      { row: 12.4, ...wide, count: 18, length: 0.04 },
      { row: 13.2, ...wide, count: 18, length: 0.042 },
      { row: 14, ...wide, count: 17, length: 0.042 },
      { row: 14.9, ...wide, count: 16, length: 0.038 },
      { row: 15.6, ...wide, count: 15, length: 0.032 },
      { row: 16.3, ...wide, count: 14, length: 0.026 },
    ],
    'rena:gola',
    hex('#e3cda8', '#f6e8cb', '#fffaf0'),
  )
  return b
}

/** Chifre de rena: a haste sai pra trás, abre e volta pra frente, com os galhos nascendo dela. */
function antlers(): MeshBuilder {
  const b = new MeshBuilder(rng(hashString('rena:chifre')), 0.05)
  const colors = [HORN_DARK, HORN_DARK, HORN, HORN, HORN_TIP]
  for (const side of [1, -1]) {
    const v = (x: number, y: number, z: number) => new Vector3(side * x, y, z)
    // um lado nunca é o espelho exato do outro
    const own = side === 1 ? 1 : 0.93
    const beam = new CatmullRomCurve3([v(0.0165, 0.074, 0.008), v(0.022, 0.095, 0.0), v(0.037, 0.125, -0.02), v(0.06, 0.155 * own, -0.032), v(0.08, 0.187 * own, -0.024), v(0.087, 0.217 * own, 0.002), v(0.08, 0.24 * own, 0.03)])
    const branch = (points: Vector3[], r: number, steps: number) => tube(b, new CatmullRomCurve3(points).getPoints(steps), (f) => r * (1 - f) ** 0.7 + 0.0007, 6, (f) => ramp([HORN, HORN, HORN_TIP], f))
    tube(b, beam.getPoints(16), (f) => 0.0082 * (1 - f) ** 0.6 + 0.0008, 8, (f) => ramp(colors, f))
    // a coroa, onde o chifre sai da cabeça
    blob(b, v(0.0168, 0.0775, 0.007), new Vector3(0.0118, 0.0058, 0.0118), 1, () => HORN_DARK.clone())
    const from = (k: number, ...rest: Vector3[]) => [beam.getPoint(k), ...rest]
    branch(from(0.1, v(0.025, 0.103, 0.022), v(0.02, 0.119, 0.045), v(0.014, 0.14, 0.055)), 0.0058, 6) // galho da testa
    branch(from(0.12, v(0.036, 0.104, 0.02), v(0.04, 0.121, 0.038)), 0.0046, 5)
    branch(from(0.36, v(0.049, 0.151, -0.002), v(0.052, 0.176, 0.012)), 0.005, 5)
    branch(from(0.58, v(0.083, 0.185 * own, -0.046), v(0.092, 0.21 * own, -0.056)), 0.0046, 5)
    branch(from(0.76, v(0.1, 0.222 * own, -0.012), v(0.107, 0.247 * own, -0.014)), 0.0042, 5)
    branch(from(0.88, v(0.081, 0.249 * own, 0.014), v(0.077, 0.268 * own, 0.012)), 0.0036, 5)
  }
  return b
}

/** Coleira de couro vermelho com debrum dourado, por cima da gola, seguindo a volta do pescoço. */
const COLLAR = { y: 0.318, z: 0.147, angle: 0.42 }
function collar(): MeshBuilder {
  const b = new MeshBuilder(rng(37), 0.03)
  const axis = new Vector3(0, Math.cos(COLLAR.angle), Math.sin(COLLAR.angle))
  const back = new Vector3(0, Math.sin(COLLAR.angle), -Math.cos(COLLAR.angle))
  const band = [
    [-0.0095, 0.0016, 0],
    [-0.0088, 0.0046, 0],
    [-0.0062, 0.005, 1],
    [-0.0056, 0.0042, 2],
    [0.0056, 0.0042, 3],
    [0.0062, 0.005, 1],
    [0.0088, 0.0046, 0],
    [0.0095, 0.0016, 0],
  ]
  const rings = band.map(([along, out], row) => {
    const center = new Vector3(0, COLLAR.y, COLLAR.z).addScaledVector(axis, along)
    return ring(back, 18, (dir) => cast(BODY, center, dir, 0.075).addScaledVector(dir, out), row)
  })
  const tone = [GOLD_DEEP, GOLD, RED_DEEP, RED_LIGHT]
  skin(b, rings, (row, t) => tone[band[row][2]].clone().lerp(row === 3 || row === 4 ? RED : tone[band[row][2]], 0.7 * (1 - t)))
  // guizinhos em volta
  for (const a of [0.45, 0.62, 0.8, 1.2, 1.38, 1.55]) {
    const center = new Vector3(0, COLLAR.y, COLLAR.z)
    const dir = new Vector3(Math.sin(a * Math.PI), 0, 0).addScaledVector(back, Math.cos(a * Math.PI))
    blob(b, cast(BODY, center, dir, 0.075).addScaledVector(dir, 0.0062), new Vector3(0.0044, 0.0044, 0.0044), 1, (h) => ramp([GOLD_DEEP, GOLD, GOLD_LIGHT], 0.5 + h * 0.5))
  }
  return b
}

/** Guizo: argola, bola dourada com cinta e a fenda em cruz embaixo. Pende da origem pra baixo. */
function bell(): MeshBuilder {
  const b = new MeshBuilder(rng(41), 0.03)
  const r = 0.0125
  const center = new Vector3(0, -0.018, 0.003)
  tube(b, Array.from({ length: 9 }, (_, i) => new Vector3(Math.sin((i / 8) * TAU) * 0.004, -0.0035 - Math.cos((i / 8) * TAU) * 0.004, 0.003)), () => 0.0011, 5, () => GOLD.clone())
  blob(b, center, new Vector3(r, r, r), 2, (h) => ramp([GOLD_DEEP, GOLD, GOLD, GOLD_LIGHT], 0.5 + h * 0.5))
  const belt = Array.from({ length: 17 }, (_, i) => center.clone().add(new Vector3(Math.sin((i / 16) * TAU) * r, 0, Math.cos((i / 16) * TAU) * r)))
  tube(b, belt, () => 0.0014, 5, () => GOLD_LIGHT.clone())
  for (const turned of [0, Math.PI / 2]) {
    const slit = Array.from({ length: 9 }, (_, i) => {
      const a = lerp(-0.95, 0.95, i / 8)
      return center.clone().add(new Vector3(Math.sin(a) * Math.cos(turned), -Math.cos(a), Math.sin(a) * Math.sin(turned)).multiplyScalar(r * 0.99))
    })
    tube(b, slit, () => 0.0011, 4, () => new Color('#3a240c'))
  }
  return b
}

/** Nariz vermelho: bola lisa que acende (material próprio). Desenhada em relação à base da cabeça. */
function redNose(): BufferGeometry {
  const b = new MeshBuilder(rng(43), 0)
  const center = new Vector3(0, 0.0235, 0.102)
  const size = new Vector3(0.0155, 0.0145, 0.014)
  blob(b, center, size, 3, (h) => ramp([RED_DEEP, new Color('#e22f3a'), new Color('#ff4c4c')], 0.5 + h * 0.5))
  const dir = new Vector3(0.35, 0.62, 0.7).normalize()
  const at = center.clone().add(dir.clone().multiply(size).multiplyScalar(1.03))
  const side = new Vector3().crossVectors(Y, dir).normalize()
  const up = new Vector3().crossVectors(dir, side)
  b.fan(at, Array.from({ length: 9 }, (_, i) => at.clone().addScaledVector(side, Math.cos((i / 8) * TAU) * 0.0032).addScaledVector(up, Math.sin((i / 8) * TAU) * 0.0024)), EYE_SHINE, EYE_SHINE, 0, false)
  return b.build()
}

// ---------- tudo junto ----------

export interface FawnGeometry {
  body: BufferGeometry
  eye: BufferGeometry
  lid: BufferGeometry
  /** só na versão de natal */
  nose?: BufferGeometry
}

const cache = new Map<boolean, FawnGeometry>()

/** O cervinho, normal ou de natal (feito uma vez e guardado: é sempre igual). */
export function fawnGeometry(festive = false): FawnGeometry {
  const known = cache.get(festive)
  if (known) return known
  // queixo: a parte de baixo do focinho segue a mandíbula
  const headWeights = (p: Vector3): Weights => {
    const jaw = smooth(HEAD_AT.z + 0.026, HEAD_AT.z + 0.055, p.z) * smooth(HEAD_AT.y + 0.0135, HEAD_AT.y + 0.0085, p.y)
    return [['head', 1 - jaw], ['jaw', jaw]]
  }
  const tailWeights = (bone: { y: number; z: number }) => (p: Vector3): Weights => {
    const k = smooth(0.02, 0.05, Math.hypot(p.y - bone.y, p.z - bone.z))
    return [['tail1', 1 - k], ['tail2', k]]
  }
  const parts: Part[] = [
    { mesh: trunk(), weights: bodyWeights },
    ...[0, 1, 2, 3].flatMap(leg),
    { mesh: head(), at: 'head', weights: headWeights },
    { mesh: ear(), at: 'earL', weights: only('earL') },
    { mesh: ear(), at: 'earR', weights: only('earR') },
    { mesh: tail(), at: 'tail1', weights: tailWeights(RIG.tail) },
  ]
  if (festive) {
    parts.push(
      { mesh: winterRuff(), weights: bodyWeights },
      { mesh: collar(), weights: bodyWeights },
      { mesh: antlers(), at: 'head', weights: only('head') },
      { mesh: bell(), at: 'bell', weights: only('bell') },
    )
  } else {
    parts.push({ mesh: nosePad(), at: 'head', weights: only('head') })
  }
  const made: FawnGeometry = { body: assemble(parts), eye: eye(), lid: lid(), nose: festive ? redNose() : undefined }
  cache.set(festive, made)
  return made
}
