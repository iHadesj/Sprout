// O braço que desce do céu pra regar: esqueleto (ombro, cotovelo, pulso) e o jeito de mexer.
// Só contas, sem three.js na tela: dá pra testar.
//
// O que faz um braço parecer de gente (princípios clássicos de animação):
// - Juntas de verdade e com limite. O cotovelo é uma dobradiça, achada por IK de dois ossos:
//   dado onde está o ombro e onde a mão precisa estar, o cotovelo cai no único lugar possível,
//   sempre dobrando pro mesmo lado (o "pole vector"). Ossos nunca esticam nem encolhem.
// - Despejar é GIRAR O ANTEBRAÇO no próprio eixo (pronação, como girar uma maçaneta), com a mão
//   segurando a alça por cima como num guidão. Assim o pulso não precisa dobrar (era isso que
//   deixava a mão anterior "uncanny": tudo acontecia numa dobra só do pulso).
// - Quebra sucessiva das juntas: o ombro começa, o cotovelo vem atrás e a mão chega por último;
//   ninguém se mexe junto e no mesmo ritmo.
// - Aceleração e desaceleração, peso e balanço: tudo é levado por MOLAS (não por curvas fixas).
//   A mola sai devagar, chega devagar e, pouco amortecida, passa um tico do ponto e volta: o
//   regador cheio "assenta" quando chega e balança de leve quando desinclina.
// - Antecipação: antes de inclinar pra frente, o regador recua um pouquinho pra trás.
// - Arcos: com ombro parado e ossos rígidos, a mão naturalmente anda em arco.
// - Mão de gente não é parada: um tremor bem pequeno enquanto rega.
//
// Coordenadas: as do braço (unidades do regador), com +x apontando pro centro da ilha (pra onde
// sai a água), +y pra cima e +z pro lado de onde o braço vem.
import { Vector3 } from 'three'
import { WATER_ARRIVE_S, WATER_POUR_S, WATER_TILT_S, WATER_UNTILT_S } from './giftTiming'

/**
 * Proporções de gente, aumentadas junto com a mão: perto do regador (que é grande, de jardim),
 * um braço em tamanho real parecia de criança.
 */
export const ARM_SCALE = 1.6
/** antebraço (~27 cm) e braço (~30 cm), na escala do regador */
export const FOREARM = 0.78 * ARM_SCALE
export const UPPER_ARM = 0.86 * ARM_SCALE

/** Inclinação máxima do regador (rad): o chuveirinho fica um pouco abaixo da horizontal. */
export const POUR_ROLL = 1

/** Pose de descanso: antebraço subindo de leve pro lado, braço subindo pra nuvem. */
const FOREARM_REST = new Vector3(0.05, 0.36, 1).normalize()
const UPPER_REST = new Vector3(-0.25, 1, 0.22).normalize()

export interface Rest {
  wrist: Vector3
  elbow: Vector3
  shoulder: Vector3
  /** pra que lado o cotovelo dobra */
  pole: Vector3
}

/** Pose de descanso com o pulso em (0, h, 0). */
export function restPose(h: number): Rest {
  const wrist = new Vector3(0, h, 0)
  const elbow = wrist.clone().addScaledVector(FOREARM_REST, FOREARM)
  const shoulder = elbow.clone().addScaledVector(UPPER_REST, UPPER_ARM)
  const middle = wrist.clone().add(shoulder).multiplyScalar(0.5)
  return { wrist, elbow, shoulder, pole: elbow.clone().sub(middle).normalize() }
}

/**
 * IK de dois ossos: onde fica o cotovelo, com o ombro em `shoulder` e o pulso em `wrist`.
 * Se o pulso estiver longe demais, ele é puxado até onde o braço alcança (devolve o pulso
 * corrigido junto), pra osso nenhum esticar.
 */
export function solveElbow(shoulder: Vector3, wrist: Vector3, pole: Vector3, elbow: Vector3): void {
  const toWrist = wrist.clone().sub(shoulder)
  const reach = UPPER_ARM + FOREARM - 1e-3
  const shortest = Math.abs(UPPER_ARM - FOREARM) + 1e-3
  let d = toWrist.length()
  const axis = toWrist.clone().divideScalar(Math.max(d, 1e-6))
  if (d > reach) {
    d = reach
    wrist.copy(shoulder).addScaledVector(axis, d)
  } else if (d < shortest) {
    d = shortest
    wrist.copy(shoulder).addScaledVector(axis, d)
  }
  // lei dos cossenos: quanto do braço vai ao longo da linha ombro-pulso e quanto pro lado
  const along = (UPPER_ARM * UPPER_ARM - FOREARM * FOREARM + d * d) / (2 * d)
  const out = Math.sqrt(Math.max(0, UPPER_ARM * UPPER_ARM - along * along))
  const bend = pole.clone().addScaledVector(axis, -pole.dot(axis)).normalize()
  elbow.copy(shoulder).addScaledVector(axis, along).addScaledVector(bend, out)
}

/** Mola (posição e velocidade). `hz` = quão rápida; `damping` < 1 passa um tico e volta. */
export interface Spring {
  x: number
  v: number
}

export function stepSpring(s: Spring, target: number, hz: number, damping: number, dt: number): void {
  const w = 2 * Math.PI * hz
  // passos pequenos: a mola fica estável mesmo com quadro lento
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)))
  const h = dt / steps
  for (let i = 0; i < steps; i++) {
    s.v += (w * w * (target - s.x) - 2 * damping * w * s.v) * h
    s.x += s.v * h
  }
}

const T_TILT = WATER_ARRIVE_S
const T_UNTILT = WATER_ARRIVE_S + WATER_TILT_S + WATER_POUR_S
const T_LEAVE = T_UNTILT + WATER_UNTILT_S

/** Onde cada parte QUER estar no instante t (as molas é que levam até lá). */
export interface ArmTargets {
  /** quanto o ombro está acima do lugar dele (chegando do céu / indo embora) */
  shoulderLift: number
  /** o ombro empurra pra frente antes de inclinar (ele lidera) */
  shoulderForward: number
  handLift: number
  handForward: number
  /** giro do antebraço: + recua (antecipação), − inclina pra frente e despeja */
  roll: number
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
/** sai rápido e chega devagar */
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3
/** sai devagar, acelera no meio, chega devagar */
const easeInOut = (x: number) => {
  const k = clamp01(x)
  return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2
}

/** Quanto tempo leva a descida do céu e a subida de volta (o resto é a mola assentando). */
const DESCENT_S = 1.25
const ASCENT_S = 1.4

/**
 * Altura extra (acima do lugar) de uma parte que chega `lag` segundos depois do ombro: desce
 * desacelerando e, no fim, sobe saindo devagar. A mola por cima dá o peso (assenta e balança).
 */
function lift(t: number, sky: number, lag: number): number {
  const down = sky * (1 - easeOut((t - lag) / DESCENT_S))
  const up = sky * easeInOut((t - T_LEAVE - lag) / ASCENT_S)
  return t - lag < T_LEAVE ? down : up
}

/** `sky`: de quão alto o braço vem (unidades do regador). */
export function armTargets(t: number, sky: number, tremor: boolean): ArmTargets {
  const preparing = t >= T_TILT - 0.35 && t < T_TILT
  const pouring = t >= T_TILT && t < T_UNTILT
  const pour = (t - T_TILT) / (T_UNTILT - T_TILT)
  // tremor de mão: duas ondas que não se repetem juntas, bem pequenas
  const shake = tremor && pouring ? Math.sin(t * 7.3) * 0.012 + Math.sin(t * 3.1 + 1.3) * 0.01 : 0
  return {
    shoulderLift: lift(t, sky, 0),
    shoulderForward: t >= T_TILT - 0.45 && t < T_UNTILT + 0.15 ? 0.14 : 0,
    // a mão vem um pouco atrás do ombro (descendo e subindo): quebra sucessiva das juntas
    handLift: lift(t, sky, 0.12) + (pouring ? 0.09 + shake * 0.5 : 0),
    handForward: t >= T_TILT - 0.25 && t < T_UNTILT ? 0.2 : 0,
    roll: preparing ? 0.13 : pouring ? -(POUR_ROLL + 0.07 * Math.sin(Math.min(1, pour) * Math.PI)) + shake : 0,
  }
}

/** Ritmo de cada parte: o ombro é o mais rápido (lidera), a mão vem atrás (segue). */
export const SPRINGS = {
  shoulderLift: { hz: 1.6, damping: 0.7 },
  handLift: { hz: 1.3, damping: 0.6 },
  forward: { hz: 0.9, damping: 0.85 },
  roll: { hz: 1, damping: 0.6 },
} as const
