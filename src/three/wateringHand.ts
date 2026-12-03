// Peças low poly da regada: a mão (sem luva) segurando a alça do regador por cima, como num
// guidão; os ossos do braço (antebraço e braço, cada um um cilindro de 1 de altura que a cena
// estica entre as juntas), a bolinha do cotovelo, a nuvem de onde o braço sai e a mancha de
// terra molhada. Sem roupa: é um braço de gente, com a pele facetada igual ao resto da cena.
//
// Mão "canônica": o pulso fica na origem, o antebraço vai pra +z e a mão pra −z, com a palma
// pra baixo. A alça (eixo x) passa embaixo da palma, em BAR: os dedos dão a volta nela pela
// frente e o polegar por trás. Girar a mão em torno de z (o eixo do antebraço) inclina o
// regador pra frente: é a pronação, o movimento de girar uma maçaneta.
import { CircleGeometry, Color, IcosahedronGeometry, Vector3, type BufferGeometry } from 'three'
import { ARM_SCALE } from './armRig'
import { MeshBuilder } from './meshBuilder'
import { rng } from './random'
import { lathe, ramp, tube } from './treeGeometry'

/** Raio da alça do regador (wateringCanGeometry): os dedos fecham em volta dela. */
const HANDLE_RADIUS = 0.045
/** Centro da alça embaixo da palma, a partir do pulso (no tamanho final). */
export const BAR = new Vector3(0, -0.112, -0.27).multiplyScalar(ARM_SCALE)
/** O topo da alça, nas coordenadas do regador. */
const CAN_HANDLE_TOP = new Vector3(-0.08, 1.145, 0)
/** Onde fica o regador (a origem dele) pra alça cair dentro da mão. */
export const CAN_OFFSET = BAR.clone().sub(CAN_HANDLE_TOP)

// pele: sombra, meio e luz (o rosado nas pontas dos dedos e nos nós)
const SKIN = [new Color('#c48e72'), new Color('#e0ac8e'), new Color('#f3cdb0')]
const FLUSH = new Color('#eaa995')
const CLOUD = [new Color('#eef2f7'), new Color('#f8fafc'), new Color('#ffffff')]

/** Elipsoide facetado (icosaedro esticado). */
function blob(b: MeshBuilder, center: Vector3, size: Vector3, colors: Color[], detail = 1) {
  const ico = new IcosahedronGeometry(1, detail)
  const pos = ico.getAttribute('position')
  const v = [new Vector3(), new Vector3(), new Vector3()]
  for (let i = 0; i < pos.count; i += 3) {
    for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, i + k)
    const h = (v[0].y + v[1].y + v[2].y) / 3
    b.triangle(
      v[0].clone().multiply(size).add(center),
      v[1].clone().multiply(size).add(center),
      v[2].clone().multiply(size).add(center),
      ramp(colors, 0.5 + h * 0.5),
    )
  }
  ico.dispose()
}

/**
 * A mão fechada na alça, em proporção de gente (e depois aumentada junto com o braço). Tudo
 * é desenhado em tamanho real em volta de uma alça "real" e escalado no fim: assim os dedos
 * encostam na alça certinho no tamanho final.
 */
export function handGeometry(): BufferGeometry {
  const b = new MeshBuilder(rng(53), 0.05)
  const bar = BAR.clone().divideScalar(ARM_SCALE)
  const handle = HANDLE_RADIUS / ARM_SCALE
  // ponto em volta da alça, no plano y-z: φ = 0 em cima, 90° na frente (−z, longe do pulso)
  const around = (x: number, phi: number, r: number, side = -1) => {
    const a = (phi * Math.PI) / 180
    return new Vector3(x, bar.y + Math.cos(a) * r, bar.z + side * Math.sin(a) * r)
  }

  // medidas de mão de adulto, com 1 unidade do regador ≈ 35 cm (1 cm ≈ 0,029):
  // palma 8,5 × 10 cm, 3 cm de grossura; dedo 1,8 cm de grossura; pulso 6 × 4 cm.
  // pulso: curtinho e achatado, entra no antebraço
  tube(b, [new Vector3(0, -0.01, 0.09), new Vector3(0, -0.02, 0), new Vector3(0, -0.035, -0.08)], (f) => 0.075 - f * 0.01, 8, (f) => ramp(SKIN, 0.45 + f * 0.1))
  // costas da mão: achatadas, um pouco mais largas nos nós dos dedos
  blob(b, new Vector3(0, -0.045, -0.17), new Vector3(0.1, 0.042, 0.13), SKIN)
  blob(b, new Vector3(0, -0.055, -0.27), new Vector3(0.122, 0.04, 0.055), [SKIN[1], SKIN[2], FLUSH])

  // dedos: do nó, por cima da alça, descem pela frente e fecham por baixo
  const fingers: [number, number, number][] = [
    // x, até onde fecha (graus), grossura
    [-0.09, 205, 0.024],
    [-0.03, 230, 0.027],
    [0.03, 226, 0.026],
    [0.088, 200, 0.022],
  ]
  for (const [x, end, r] of fingers) {
    const R = handle + r + 0.002
    const points = [
      new Vector3(x, -0.06, -0.29),
      around(x, 20, R * 1.08),
      around(x, 70, R),
      around(x, 125, R),
      around(x, 175, R),
      around(x, end, R * 0.95),
    ]
    tube(b, points, (f) => r * (1 - f * 0.18), 6, (f) => (f > 0.85 ? FLUSH : ramp(SKIN, 0.4 + f * 0.35)))
  }
  // polegar: sai da base da mão, pelo lado de dentro, e fecha por baixo vindo de trás
  const R = handle + 0.029
  tube(
    b,
    [new Vector3(0.1, -0.06, -0.11), new Vector3(0.12, -0.1, -0.18), around(0.09, 115, R, 1), around(0.07, 165, R, 1)],
    (f) => 0.031 - f * 0.006,
    6,
    (f) => (f > 0.85 ? FLUSH : ramp(SKIN, 0.35 + f * 0.4)),
  )
  const geometry = b.build()
  geometry.scale(ARM_SCALE, ARM_SCALE, ARM_SCALE)
  return geometry
}

/**
 * Um osso do braço: cilindro facetado de 1 de altura (a cena estica entre as juntas), de
 * seção levemente achatada e com a barriga do músculo onde ela fica de verdade.
 */
export function limbGeometry(kind: 'forearm' | 'upper'): BufferGeometry {
  const b = new MeshBuilder(rng(kind === 'forearm' ? 57 : 59), 0.04)
  const k = ARM_SCALE
  // [raio, altura]: o antebraço é fino no pulso e cheio perto do cotovelo; o braço, o bíceps no meio
  const profile: [number, number][] =
    kind === 'forearm'
      ? [
          [0.074 * k, 0],
          [0.08 * k, 0.25],
          [0.1 * k, 0.6],
          [0.112 * k, 0.82],
          [0.104 * k, 1],
        ]
      : [
          [0.104 * k, 0],
          [0.115 * k, 0.3],
          [0.125 * k, 0.55],
          [0.12 * k, 0.8],
          [0.126 * k, 1],
        ]
  lathe(b, profile, 7, (v) => v.setZ(v.z * 0.86), (row) => ramp(SKIN, 0.3 + row * 0.12))
  return b.build()
}

/**
 * Cotovelo: só pra junta não abrir quando dobra. Um pouco MENOR que os ossos ali: bolinha
 * saltada vira junta de boneco de madeira.
 */
export function elbowGeometry(): BufferGeometry {
  const b = new MeshBuilder(rng(61), 0.04)
  // cor de pele média por inteiro: com o lado escuro embaixo ela vira um "nó" marrom
  blob(b, new Vector3(0, 0, 0), new Vector3(0.094, 0.094, 0.086).multiplyScalar(ARM_SCALE), [SKIN[1], SKIN[1], SKIN[2]], 1)
  return b.build()
}

/** A nuvem de onde o braço sai (o ombro fica escondido dentro dela). */
export function cloudGeometry(): BufferGeometry {
  const b = new MeshBuilder(rng(54), 0.05)
  const puffs: [number, number, number, number][] = [
    [0, 0, 0, 0.62],
    [0.55, -0.1, 0.1, 0.46],
    [-0.58, -0.06, -0.08, 0.48],
    [0.15, 0.18, -0.4, 0.44],
    [-0.2, -0.14, 0.42, 0.42],
    [0.42, 0.08, -0.34, 0.34],
    [-0.4, 0.1, 0.32, 0.36],
  ]
  for (const [x, y, z, r] of puffs) blob(b, new Vector3(x, y, z), new Vector3(r, r * 0.68, r), CLOUD, 1)
  return b.build()
}

/** Mancha de terra molhada: um disco torto, deitado, de raio 1 (a cena escala). */
export function wetSpotGeometry(): BufferGeometry {
  const geometry = new CircleGeometry(1, 14)
  const pos = geometry.getAttribute('position')
  const random = rng(55)
  // bordinha irregular: água não molha em círculo perfeito
  for (let i = 1; i < pos.count; i++) {
    const k = 0.82 + random() * 0.3
    pos.setXY(i, pos.getX(i) * k, pos.getY(i) * k)
  }
  // fecha o anel no mesmo ponto em que começou
  pos.setXY(pos.count - 1, pos.getX(1), pos.getY(1))
  geometry.rotateX(-Math.PI / 2)
  return geometry
}
