// Peças low poly da regada: a mão de luva de jardinagem segurando o regador pela alça, a manga
// que sobe até uma nuvem (a mão "vem do céu") e a mancha de terra molhada.
// Mesmo jeito das árvores e do regador: MeshBuilder, facetas e cor por vértice.
//
// Coordenadas (unidades do regador, antes da escala da cena): a origem é o PULSO, que é o eixo
// em que a mão gira pra inclinar o regador (como um pulso de verdade, e não a alça). A alça
// fica embaixo dele, em GRIP, correndo no eixo x; o bico do regador aponta pra +x.
import { CircleGeometry, Color, IcosahedronGeometry, Vector3, type BufferGeometry } from 'three'
import { MeshBuilder } from './meshBuilder'
import { rng } from './random'
import { lathe, ramp, tube } from './treeGeometry'

/**
 * A mão é desenhada em tamanho "de luva" e depois aumentada a partir do pulso: perto do
 * regador (que é grandinho, de jardim), mão em escala real sumia em cima da alça.
 */
const HAND_SCALE = 1.45
/** Onde a mão fecha na alça, a partir do pulso (antes de aumentar). */
const GRIP_RAW = new Vector3(0, -0.42, 0)
/** Onde a mão fecha na alça, a partir do pulso, no tamanho final. */
export const GRIP = GRIP_RAW.clone().multiplyScalar(HAND_SCALE)
/** O topo da alça, nas coordenadas do regador (wateringCanGeometry). */
const CAN_HANDLE_TOP = new Vector3(-0.08, 1.145, 0)
/** Onde fica o regador (a origem dele) pra alça cair dentro da mão. */
export const CAN_OFFSET = GRIP.clone().sub(CAN_HANDLE_TOP)
/** Altura da nuvem em cima do pulso. */
export const CLOUD_Y = 3.4

const CANVAS = [new Color('#d8c39a'), new Color('#ecdcb8'), new Color('#f6ecd4')]
const SEAM = new Color('#c4ab7d')
const SLEEVE = [new Color('#ded6c6'), new Color('#efe9dc'), new Color('#faf6ee')]
const CLOUD = [new Color('#dfe6ee'), new Color('#f3f6fa'), new Color('#ffffff')]

/** Ponto no círculo em volta da alça (eixo x passando pelo GRIP). φ = 0 em cima, 90° na frente (+z). */
function aroundHandle(x: number, phi: number, r: number) {
  const a = (phi * Math.PI) / 180
  return new Vector3(x, GRIP_RAW.y + Math.cos(a) * r, Math.sin(a) * r)
}

/** Elipsoide facetado (icosaedro esticado): palma, nuvem. */
function blob(b: MeshBuilder, center: Vector3, size: Vector3, colors: Color[], detail = 1) {
  const ico = new IcosahedronGeometry(1, detail)
  const pos = ico.getAttribute('position')
  const v = [new Vector3(), new Vector3(), new Vector3()]
  for (let i = 0; i < pos.count; i += 3) {
    for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, i + k)
    // cor pela altura da face: mais clara em cima
    const h = (v[0].y + v[1].y + v[2].y) / 3
    const color = ramp(colors, 0.5 + h * 0.5)
    b.triangle(
      v[0].clone().multiply(size).add(center),
      v[1].clone().multiply(size).add(center),
      v[2].clone().multiply(size).add(center),
      color,
    )
  }
  ico.dispose()
}

/**
 * A luva fechada na alça: cano da luva (com o punho na cor do jardim), costas da mão por cima
 * da alça, quatro dedos dobrados em volta dela pela frente e o polegar por trás.
 */
export function gloveGeometry(cuffHex: string): BufferGeometry {
  const b = new MeshBuilder(rng(53), 0.07)
  const cuff = new Color(cuffHex)
  const cuffLight = cuff.clone().lerp(new Color('#ffffff'), 0.3)

  // cano da luva: estreito no pulso, abrindo no punho (que entra na manga)
  const profile: [number, number][] = [
    [0.1, -0.31],
    [0.108, -0.2],
    [0.118, -0.12],
    [0.13, -0.08],
    [0.142, -0.02],
    [0.146, 0.05],
    [0, 0.05],
  ]
  lathe(b, profile, 10, (v) => v, (row) => (row >= 3 ? (row === 3 ? cuff : cuffLight) : ramp(CANVAS, 0.3 + row * 0.2)))

  // costas da mão, deitadas em cima da alça
  blob(b, new Vector3(0, GRIP_RAW.y + 0.1, 0.012), new Vector3(0.155, 0.085, 0.125), CANVAS)

  // dedos: saem dos nós (na frente da palma) e dobram em volta da alça
  // em volta da alça (que não aumenta com a mão): o dedo encosta nela depois de aumentado
  const R = 0.045 / HAND_SCALE + 0.034
  for (const x of [-0.105, -0.035, 0.035, 0.105]) {
    const bend = Math.abs(x) > 0.07 ? 0.92 : 1 // os de fora um pouco mais curtos
    const points = [
      new Vector3(x, GRIP_RAW.y + 0.085, 0.095),
      aroundHandle(x, 62, R * 1.06),
      aroundHandle(x, 100, R),
      aroundHandle(x, 145, R),
      aroundHandle(x, 190 * bend, R * 0.98),
      aroundHandle(x, 222 * bend, R * 0.9),
    ]
    tube(b, points, (f) => 0.036 - f * 0.006, 6, (f) => (f < 0.12 ? SEAM : ramp(CANVAS, 0.35 + f * 0.4)))
  }
  // polegar: pelo outro lado, por trás da alça
  tube(
    b,
    [new Vector3(0.12, GRIP_RAW.y + 0.07, -0.07), new Vector3(0.11, GRIP_RAW.y + 0.03, -0.1), aroundHandle(0.085, -110, R), aroundHandle(0.06, -150, R * 0.95)],
    (f) => 0.04 - f * 0.008,
    6,
    (f) => ramp(CANVAS, 0.3 + f * 0.5),
  )
  const geometry = b.build()
  geometry.scale(HAND_SCALE, HAND_SCALE, HAND_SCALE) // a partir do pulso, que é a origem
  return geometry
}

/** A manga que sobe do pulso até a nuvem, e a nuvem de onde ela sai. Não gira com a mão. */
export function sleeveGeometry(): BufferGeometry {
  const random = rng(54)
  const b = new MeshBuilder(random, 0.05)
  // manga: começa um pouco abaixo do pulso (o punho da luva entra nela) e vai alargando
  const points = Array.from({ length: 8 }, (_, i) => new Vector3(Math.sin(i * 0.5) * 0.012, -0.08 + (i / 7) * (CLOUD_Y + 0.12), 0))
  tube(b, points, (f) => 0.158 * HAND_SCALE + f * 0.05, 9, (f) => ramp(SLEEVE, 0.2 + f * 0.8))
  // nuvem fofa: bolotas facetadas em volta do fim da manga
  const puffs: [number, number, number, number][] = [
    [0, 0.05, 0, 0.62],
    [0.55, -0.08, 0.12, 0.44],
    [-0.56, -0.06, -0.06, 0.46],
    [0.18, 0.2, -0.36, 0.42],
    [-0.22, -0.12, 0.4, 0.4],
    [0.42, 0.1, -0.3, 0.32],
  ]
  for (const [x, y, z, r] of puffs) blob(b, new Vector3(x, CLOUD_Y + y, z), new Vector3(r, r * 0.68, r), CLOUD, 1)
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
