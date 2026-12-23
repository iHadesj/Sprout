// Os ossos do cervinho (ver Fawn.tsx). O corpo é uma pele só (fawnGeometry.ts) presa a eles:
// cada ponto da pele segue um ou mais ossos, com pesos, e é por isso que pescoço, ombro e coxa
// dobram sem abrir emenda. As medidas são as do RIG (fawnMotion.ts), as mesmas da conta dos cascos.
import { Bone, Quaternion, Skeleton, Vector3 } from 'three'
import { hoofAngle, footY, RIG, settle, spineAt, type FawnPose, type LegPose } from './fawnMotion'
import { lerp, smooth } from './random'

const AXIS_X = new Vector3(1, 0, 0)
const AXIS_Y = new Vector3(0, 1, 0)
const AXIS_Z = new Vector3(0, 0, 1)

/** Onde as orelhas nascem, em relação à base da cabeça. */
export const EAR = { x: 0.0265, y: 0.0675, z: -0.013 }

/**
 * Nome -> [osso pai, posição em relação ao pai]. A ordem é a do índice que a pele usa.
 * Pernas: [frente esq., frente dir., trás esq., trás dir.], cada uma com coxa, canela e casco.
 */
const { pivotY, neck, front, hind, tail, hoof } = RIG
const LAYOUT = {
  body: [null, 0, pivotY, 0],
  pelvis: ['body', 0, 0, 0],
  chest: ['body', 0, 0, 0],
  // costelas: só a pele do tronco, sem nada pendurado (respirar e sacudir não mexem nas pernas)
  ribs: ['chest', 0, 0, 0.03],
  neck1: ['chest', 0, neck.y - pivotY, neck.z],
  neck2: ['neck1', 0, neck.bone, 0],
  neck3: ['neck2', 0, neck.bone, 0],
  head: ['neck3', 0, neck.bone, 0],
  jaw: ['head', 0, 0.02, 0.012],
  earL: ['head', EAR.x, EAR.y, EAR.z],
  earR: ['head', -EAR.x, EAR.y, EAR.z],
  tail1: ['pelvis', 0, tail.y - pivotY, tail.z],
  tail2: ['tail1', 0, 0.034, 0],
  upper0: ['chest', front.x, front.y - pivotY, front.z],
  upper1: ['chest', -front.x, front.y - pivotY, front.z],
  upper2: ['pelvis', hind.x, hind.y - pivotY, hind.z],
  upper3: ['pelvis', -hind.x, hind.y - pivotY, hind.z],
  lower0: ['upper0', 0, -front.upper, 0],
  lower1: ['upper1', 0, -front.upper, 0],
  lower2: ['upper2', 0, -hind.upper, 0],
  lower3: ['upper3', 0, -hind.upper, 0],
  hoof0: ['lower0', 0, hoof - front.lower, 0],
  hoof1: ['lower1', 0, hoof - front.lower, 0],
  hoof2: ['lower2', 0, hoof - hind.lower, 0],
  hoof3: ['lower3', 0, hoof - hind.lower, 0],
  // guizo da coleira de natal, pendurado na garganta
  bell: ['neck2', 0, 0.006, 0.041],
} as const satisfies Record<string, readonly [string | null, number, number, number]>

export type BoneName = keyof typeof LAYOUT
export const BONE_NAMES = Object.keys(LAYOUT) as BoneName[]
export const boneIndex = (name: BoneName) => BONE_NAMES.indexOf(name)

export interface FawnBones {
  bone: Record<BoneName, Bone>
  skeleton: Skeleton
}

/** Pra onde a cabeça vira pra achar a câmera, em relação ao corpo. */
export interface FawnLook {
  yaw: number
  pitch: number
}

/** O que é somado por cima da pose, sem mexer no roteiro: o mouse e o que balança por inércia. */
export interface FawnExtras {
  /** cada orelha [esq., dir.]: pra trás (+) ou pra frente, em radianos */
  ears?: [number, number]
  /** cabeça tombando pro lado (radianos, + = pra esquerda dele) */
  tilt?: number
  /** ponta do rabo: [pra cima e pra baixo, pro lado], atrasada em relação à base */
  tail?: [number, number]
  /** guizo: [pra frente e pra trás, pro lado] */
  bell?: [number, number]
}

/** Orelha: -1 = deitada pra trás, 0 = solta, 1 = em pé. Devolve [abrir pro lado, girar, tombar]. */
function earAngles(state: number): [number, number, number] {
  const loose = [0.75, 0.6, -0.25]
  const target = state >= 0 ? [0.42, 0.26, 0.04] : [0.55, 0.7, -1.0]
  const k = Math.abs(state)
  return [lerp(loose[0], target[0], k), lerp(loose[1], target[1], k), lerp(loose[2], target[2], k)]
}

const q = new Quaternion()
const turn = new Quaternion()

/** Põe os ossos na pose. */
export function applyPose({ bone }: FawnBones, pose: FawnPose, look: FawnLook, extras: FawnExtras = {}) {
  const { pitch, y } = settle(pose)
  bone.body.position.y = RIG.pivotY + y
  bone.body.rotation.set(pitch, 0, pose.roll)
  bone.pelvis.rotation.x = spineAt('hind', pose.spine)
  bone.chest.rotation.x = spineAt('front', pose.spine)
  const air = 1 + 0.028 * pose.breath
  bone.ribs.scale.set(air, 1 + 0.018 * pose.breath, 1)
  bone.ribs.rotation.z = pose.skin

  const legs: LegPose[] = [pose.front[0], pose.front[1], pose.hind[0], pose.hind[1]]
  legs.forEach((leg, i) => {
    const pair = i < 2 ? 'front' : 'hind'
    const height = y + footY(pair, leg, pitch, pose.roll, i % 2 === 0 ? 1 : -1, pose.spine)
    // x: pra frente e pra trás; z: abrir pro lado (pastar, firmar na sacudida)
    bone[`upper${i}` as BoneName].rotation.set(leg.upper, 0, leg.out ?? 0)
    bone[`lower${i}` as BoneName].rotation.x = leg.lower
    // o casco desfaz a inclinação da perna pros dois lados: a sola fica chapada no chão
    bone[`hoof${i}` as BoneName].rotation.set(hoofAngle(pair, leg, pitch, pose.spine, height), 0, -(leg.out ?? 0) - pose.roll)
  })

  // o pescoço faz parte da virada e a cabeça faz o resto
  const yaw = look.yaw * pose.look
  const side = yaw * 0.13 + pose.sway * 0.34
  const [n1, n2, n3] = RIG.neck.split
  bone.neck1.rotation.set(pose.neck * n1, side, 0, 'YXZ')
  bone.neck2.rotation.set(pose.neck * n2, side, 0, 'YXZ')
  bone.neck3.rotation.set(pose.neck * n3, side, 0, 'YXZ')
  // dobrado até o chão o pescoço também estica, pro focinho alcançar a grama
  const reach = RIG.neck.bone * (1 + 0.34 * smooth(1.5, 2.5, pose.neck))
  bone.neck2.position.y = reach
  bone.neck3.position.y = reach
  bone.head.position.y = reach
  // a cabeça desfaz a inclinação do pescoço e quase toda a do corpo (bicho correndo mantém o
  // olhar nivelado) e só então vira, levanta e tomba
  q.setFromAxisAngle(AXIS_X, -pose.neck - 0.75 * (pitch + spineAt('front', pose.spine)))
  q.multiply(turn.setFromAxisAngle(AXIS_Y, yaw * 0.6))
  q.multiply(turn.setFromAxisAngle(AXIS_X, pose.headPitch + look.pitch * pose.look))
  q.multiply(turn.setFromAxisAngle(AXIS_Z, pose.headRoll + (extras.tilt ?? 0)))
  bone.head.quaternion.copy(q)
  bone.jaw.rotation.set(pose.jaw[1], pose.jaw[0], 0)

  for (const [i, name] of (['earL', 'earR'] as const).entries()) {
    const s = i === 0 ? 1 : -1
    const [open, spin, tip] = earAngles(pose.ears[i])
    const flick = extras.ears?.[i] ?? 0
    bone[name].rotation.set(tip + flick, s * (spin + flick * 0.6), -s * open)
  }
  bone.tail1.rotation.set(lerp(-2.75, -0.45, pose.tail), 0, pose.tailWag * 0.7)
  bone.tail2.rotation.set(lerp(-0.12, 0.3, pose.tail) + (extras.tail?.[0] ?? 0), 0, pose.tailWag * 0.4 + (extras.tail?.[1] ?? 0))
  // o guizo pende sempre pra baixo, seja qual for a dobra do pescoço
  const under = pose.neck * (n1 + n2) + pitch + spineAt('front', pose.spine)
  bone.bell.rotation.set(-under + (extras.bell?.[0] ?? 0), 0, (extras.bell?.[1] ?? 0) - pose.roll)
}

/** Em pé, parado: a pose em que a pele foi desenhada. */
export const BIND_POSE: FawnPose = {
  lift: 0,
  pitch: 0,
  roll: 0,
  contact: [0, 0],
  squash: 1,
  front: [{ upper: 0, lower: 0 }, { upper: 0, lower: 0 }],
  hind: [{ ...RIG.hindRest }, { ...RIG.hindRest }],
  neck: 0.5,
  sway: 0,
  headPitch: 0,
  headRoll: 0,
  look: 0,
  ears: [0, 0],
  tail: 0,
  tailWag: 0,
  blink: 0,
  spine: 0,
  breath: 0,
  skin: 0,
  jaw: [0, 0],
}

/** Monta os ossos na pose de desenho. O osso `body` é a raiz. */
export function buildBones(): FawnBones {
  const bone = {} as Record<BoneName, Bone>
  for (const name of BONE_NAMES) {
    const [parent, x, y, z] = LAYOUT[name]
    const b = new Bone()
    b.name = name
    b.position.set(x, y, z)
    bone[name] = b
    if (parent) bone[parent].add(b)
  }
  const made = { bone, skeleton: null as unknown as Skeleton }
  applyPose(made, BIND_POSE, { yaw: 0, pitch: 0 })
  bone.body.position.y = RIG.pivotY
  bone.body.updateMatrixWorld(true)
  // o esqueleto guarda onde cada osso está agora: é em relação a isso que a pele vai se mexer
  made.skeleton = new Skeleton(BONE_NAMES.map((name) => bone[name]))
  return made
}
