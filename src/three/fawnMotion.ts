// O movimento do cervinho da surpresa (ver src/three/Fawn.tsx), todo em funções puras:
// dado o tempo, devolvem a pose (ângulo de cada perna, pescoço, orelhas, rabo) e por onde ele
// anda. Nada aqui conhece o three.js nem a tela, então dá pra testar no Vitest.
//
// A cena em três atos: entra pulando, para e olha pra câmera, leva um susto e corre pra trás
// da árvore velha. O caminho da fuga é descrito em relação à câmera ("a" = pro lado, "b" = pra
// perto da câmera, com a árvore na origem): assim ele sempre passa por trás do tronco, de
// qualquer ângulo.
import { clamp, hashString, lerp, rng, smooth } from './random'

const TAU = Math.PI * 2

export interface Vec2 {
  x: number
  z: number
}

/** Ângulos de uma perna, em radianos: positivo leva o casco pra trás. */
export interface LegPose {
  upper: number
  lower: number
  /** abre a perna pro lado, girando no quadril: positivo leva o casco pro +x (o lado da perna esquerda) */
  out?: number
}

export interface FawnPose {
  /** altura do casco mais baixo acima do chão (só vale com as patas no ar) */
  lift: number
  /** inclinação do corpo: positivo = focinho pra baixo */
  pitch: number
  /** tombo lateral do tronco: o peso caindo pra um lado no pulo, e a sacudida */
  roll: number
  /**
   * Quanto cada par de patas está apoiado [frente, trás]: 1 = cascos plantados no chão,
   * 0 = no ar. Com um par só apoiado, o corpo gira em volta dele (é o que deixa a pata de trás
   * empurrar o chão no pulo, em vez de o bicho inteiro levitar).
   */
  contact: [number, number]
  /** achatar/esticar o corpo (1 = normal) */
  squash: number
  /** pernas [esquerda, direita] */
  front: [LegPose, LegPose]
  hind: [LegPose, LegPose]
  /** pescoço: 0 = em pé, maior = dobrado pra frente e pra baixo (dividido entre as duas juntas) */
  neck: number
  /** pescoço pro lado (radianos): o balanço da sacudida, o mexer de quem belisca a grama */
  sway: number
  headPitch: number
  /** cabeça de ladinho (curiosidade), ou girando em volta do focinho (sacudida) */
  headRoll: number
  /** 0 a 1: quanto a cabeça segue a câmera */
  look: number
  /** orelhas [esquerda, direita]: -1 = deitadas pra trás, 0 = soltas, 1 = em pé */
  ears: [number, number]
  /** 0 = rabo baixo, 1 = em pé mostrando o branco */
  tail: number
  tailWag: number
  /** 0 = olho aberto, 1 = fechado */
  blink: number
  /** coluna: positivo = lombo arqueado (corpo recolhido), negativo = esticado */
  spine: number
  /** respiração: -1 a 1, enche e esvazia as costelas */
  breath: number
  /** pele solta: o quanto o couro do tronco gira por cima do osso (sacudida), em radianos */
  skin: number
  /** mandíbula: pro lado (mastigando) e pra baixo, em radianos */
  jaw: [number, number]
}

/** Tamanho do cervinho na ilha (1 = 0,5 de altura até a ponta da orelha). */
export const FAWN_SIZE = 1.4

/** Medidas do esqueleto (unidades da cena, antes da escala). A geometria usa as mesmas. */
export const RIG = {
  /** altura do meio do tronco: o corpo gira em volta daqui */
  pivotY: 0.236,
  front: { x: 0.036, y: 0.215, z: 0.1, upper: 0.105, lower: 0.11 },
  hind: { x: 0.04, y: 0.225, z: -0.112, upper: 0.115, lower: 0.118 },
  /** perna de trás parada: coxa pra trás, canela voltando pra frente (o "joelho ao contrário") */
  hindRest: { upper: 0.38, lower: -0.46 },
  /** do tornozelo até a sola: o fim da canela (`lower` conta a perna inteira, com o casco) */
  hoof: 0.028,
  /**
   * Pescoço em três ossos: três dobras pequenas fazem uma curva, uma só faz um cotovelo.
   * `split` = quanto da dobra fica em cada um (bicho dobra mais lá embaixo, perto do ombro).
   */
  neck: { y: 0.25, z: 0.118, bone: 0.044, split: [0.42, 0.33, 0.25] },
  tail: { y: 0.272, z: -0.166 },
}

type Pair = 'front' | 'hind'
type V3 = [number, number, number]

// as mesmas rotações do three (rotation.x e rotation.z), escritas à mão pra não depender dele
const rotX = ([x, y, z]: V3, a: number): V3 => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]
const rotZ = ([x, y, z]: V3, a: number): V3 => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z]

/** A coluna dobra no meio: o peito gira metade pra um lado e a garupa metade pro outro. */
export const spineAt = (pair: Pair, spine: number) => (pair === 'front' ? 0.5 : -0.5) * spine

/** Onde fica o tornozelo em relação ao meio do tronco. As mesmas contas dos ossos (fawnSkeleton.ts). */
function anklePoint(pair: Pair, leg: LegPose, pitch: number, roll: number, side: number, spine: number): V3 {
  const j = RIG[pair]
  const knee = rotX([0, -(j.lower - RIG.hoof), 0], leg.lower)
  let v = rotX(rotZ([0, knee[1] - j.upper, knee[2]], leg.out ?? 0), leg.upper)
  v = rotX([v[0] + side * j.x, v[1] + j.y - RIG.pivotY, v[2] + j.z], spineAt(pair, spine))
  return rotX(rotZ(v, roll), pitch)
}

/**
 * Altura da sola do casco (0 = chão com o corpo parado) pra uma perna, com o tronco inclinado
 * `pitch` e tombado `roll`. `side` = +1 pra perna esquerda (+x), -1 pra direita. O casco apoiado
 * fica sempre chapado no chão (quem gira é o tornozelo), então a sola está `RIG.hoof` abaixo dele.
 */
export function footY(pair: Pair, leg: LegPose, pitch: number, roll = 0, side = 1, spine = 0): number {
  return RIG.pivotY + anklePoint(pair, leg, pitch, roll, side, spine)[1] - RIG.hoof
}

/** Onde o casco está pra frente ou pra trás do meio do corpo (pra conferir que ele não escorrega). */
export function footZ(pair: Pair, leg: LegPose, pitch: number, roll = 0, side = 1, spine = 0): number {
  return anklePoint(pair, leg, pitch, roll, side, spine)[2]
}

/**
 * Giro do tornozelo. Perto do chão, o que deixa o casco chapado nele; no ar, o casco pende
 * dobrado pra trás, mais quanto mais a perna está recolhida.
 */
export function hoofAngle(pair: Pair, leg: LegPose, pitch: number, spine: number, height: number): number {
  const flat = clamp(-(pitch + spineAt(pair, spine) + leg.upper + leg.lower), -1.1, 1.1)
  const loose = pair === 'front' ? 0.2 + 0.35 * Math.max(0, leg.lower) : 0.35 + 0.25 * Math.max(0, -leg.lower)
  return lerp(flat, loose, smooth(0.004, 0.045, height))
}

const lowest = (pair: Pair, legs: [LegPose, LegPose], pitch: number, roll: number, spine: number) =>
  Math.min(footY(pair, legs[0], pitch, roll, 1, spine), footY(pair, legs[1], pitch, roll, -1, spine))

/** O casco mais baixo de todos, pra uma inclinação. */
const lowestFoot = (pose: FawnPose, pitch: number) => Math.min(lowest('front', pose.front, pitch, pose.roll, pose.spine), lowest('hind', pose.hind, pitch, pose.roll, pose.spine))

/**
 * Onde o corpo fica: a inclinação e a altura do meio do tronco.
 * - Os dois pares apoiados: a inclinação é a que faz as patas da frente e de trás tocarem juntas.
 * - Um par só: esse par fica no chão e o corpo gira em volta dele (empurrar, pousar).
 * - No ar: o casco mais baixo fica `lift` acima do chão.
 * Em qualquer caso, nenhum casco afunda no chão.
 */
export function settle(pose: FawnPose): { pitch: number; y: number } {
  const [front, hind] = pose.contact
  let pitch = pose.pitch
  const both = Math.min(front, hind)
  if (both > 0) {
    // método da secante: acha a inclinação em que os dois pares de patas ficam na mesma altura
    const gap = (p: number) => lowest('front', pose.front, p, pose.roll, pose.spine) - lowest('hind', pose.hind, p, pose.roll, pose.spine)
    let p0 = 0
    let p1 = 0.05
    for (let i = 0; i < 8; i++) {
      const g0 = gap(p0)
      const g1 = gap(p1)
      if (Math.abs(g1 - g0) < 1e-9) break
      const next = clamp(p1 - (g1 * (p1 - p0)) / (g1 - g0), -0.7, 0.7)
      p0 = p1
      p1 = next
    }
    pitch = lerp(pose.pitch, p1, both)
  }
  const lowFront = lowest('front', pose.front, pitch, pose.roll, pose.spine)
  const lowHind = lowest('hind', pose.hind, pitch, pose.roll, pose.spine)
  const low = Math.min(lowFront, lowHind)
  let y = pose.lift - low
  if (front + hind > 1e-6) {
    const planted = (front * -lowFront + hind * -lowHind) / (front + hind)
    y = lerp(y, planted, Math.max(front, hind))
  }
  return { pitch, y: Math.max(y, -low) }
}

// ---------- poses ----------

const leg = (upper: number, lower: number, out = 0): LegPose => ({ upper, lower, out })

function stand(): FawnPose {
  const h = RIG.hindRest
  return {
    lift: 0,
    roll: 0,
    pitch: 0,
    contact: [1, 1],
    squash: 1,
    front: [leg(0, 0), leg(0, 0)],
    hind: [leg(h.upper, h.lower), leg(h.upper, h.lower)],
    neck: 0.5,
    sway: 0,
    headPitch: 0,
    headRoll: 0,
    look: 0,
    ears: [0.3, 0.3],
    tail: 0,
    tailWag: 0,
    blink: 0,
    spine: 0,
    breath: 0,
    skin: 0,
    jaw: [0, 0],
  }
}

function mixLeg(a: LegPose, b: LegPose, k: number): LegPose {
  return leg(lerp(a.upper, b.upper, k), lerp(a.lower, b.lower, k), lerp(a.out ?? 0, b.out ?? 0, k))
}

/** Mistura de duas poses (0 = a, 1 = b). */
export function mixPose(a: FawnPose, b: FawnPose, k: number): FawnPose {
  const n = (key: 'lift' | 'pitch' | 'roll' | 'squash' | 'neck' | 'sway' | 'headPitch' | 'headRoll' | 'look' | 'tail' | 'tailWag' | 'blink' | 'spine' | 'breath' | 'skin') => lerp(a[key], b[key], k)
  return {
    lift: n('lift'),
    roll: n('roll'),
    pitch: n('pitch'),
    contact: [lerp(a.contact[0], b.contact[0], k), lerp(a.contact[1], b.contact[1], k)],
    squash: n('squash'),
    front: [mixLeg(a.front[0], b.front[0], k), mixLeg(a.front[1], b.front[1], k)],
    hind: [mixLeg(a.hind[0], b.hind[0], k), mixLeg(a.hind[1], b.hind[1], k)],
    neck: n('neck'),
    sway: n('sway'),
    headPitch: n('headPitch'),
    headRoll: n('headRoll'),
    look: n('look'),
    ears: [lerp(a.ears[0], b.ears[0], k), lerp(a.ears[1], b.ears[1], k)],
    tail: n('tail'),
    tailWag: n('tailWag'),
    blink: n('blink'),
    spine: n('spine'),
    breath: n('breath'),
    skin: n('skin'),
    jaw: [lerp(a.jaw[0], b.jaw[0], k), lerp(a.jaw[1], b.jaw[1], k)],
  }
}

/**
 * Quadros-chave [tempo, ...valores] ligados por uma curva que passa por todos eles sem parar
 * em nenhum (Catmull-Rom: a velocidade em cada quadro vem dos vizinhos). Com o smoothstep de
 * antes, cada quadro-chave freava até zero e arrancava de novo: era isso que deixava o pulo
 * com cara de stop-motion. `loop` = a tabela é um ciclo (a última linha repete a primeira em t=1).
 */
function curve(table: number[][], u: number, loop = false): number[] {
  const last = table.length - 1
  let i = 0
  while (i < last - 1 && u > table[i + 1][0]) i++
  const a = table[i]
  const b = table[i + 1]
  // vizinhos de fora da tabela: num ciclo, vêm do outro lado (com o tempo deslocado de 1)
  const prev = i > 0 ? table[i - 1] : loop ? [table[last - 1][0] - 1, ...table[last - 1].slice(1)] : null
  const next = i + 2 <= last ? table[i + 2] : loop ? [table[1][0] + 1, ...table[1].slice(1)] : null
  const span = b[0] - a[0]
  const s = clamp((u - a[0]) / span, 0, 1)
  const s2 = s * s
  const s3 = s2 * s
  return a.slice(1).map((_, n) => {
    const c = n + 1
    // nas pontas de uma tabela que não é ciclo, a curva chega parada (o bicho começa e termina quieto)
    const m0 = prev ? ((b[c] - prev[c]) / (b[0] - prev[0])) * span : 0
    const m1 = next ? ((next[c] - a[c]) / (next[0] - a[0])) * span : 0
    return (2 * s3 - 3 * s2 + 1) * a[c] + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * b[c] + (s3 - s2) * m1
  })
}

/** Sobe de 0 a 1 e volta, em volta de `center` (largura total `width`). */
const bump = (t: number, center: number, width: number) => {
  const x = 1 - Math.abs((t - center) / (width / 2))
  return x <= 0 ? 0 : x * x * (3 - 2 * x)
}

/**
 * O mesmo bump, mas dando a volta no ciclo (u de 0 a 1 é circular). É o que o pouso precisa:
 * o tranco acontece no fim do pulo e o corpo ainda está voltando no começo do pulo seguinte.
 */
const cycleBump = (u: number, center: number, width: number) => {
  const away = Math.abs((((u - center + 1.5) % 1) + 1) % 1 - 0.5)
  const x = 1 - away / (width / 2)
  return x <= 0 ? 0 : x * x * (3 - 2 * x)
}

/** Curva de Hermite: vai de `a` (velocidade `ma`) a `b` (velocidade `mb`), com s de 0 a 1. */
function hermite(a: number, b: number, ma: number, mb: number, s: number): number {
  const s2 = s * s
  const s3 = s2 * s
  return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * ma + (-2 * s3 + 3 * s2) * b + (s3 - s2) * mb
}

/** Quanto antes de largar o chão o voo já começa a puxar o corpo (mesma unidade de `from`/`to`). */
const PUSH = 0.06

/**
 * O voo: o corpo sai do chão com a velocidade que o empurrão deu, sobe `height` acima do mais
 * alto entre decolar e pousar, e desce freando (as patas esticadas amortecem o pouso). As pernas
 * fazem o que a pose manda; só a altura do corpo segue essa curva.
 *
 * Por que não uma parábola pura: a perna de trás, girando pra trás no fim do empurrão, perde
 * alcance, então o corpo vinha quase parado e de repente arrancava na velocidade da parábola.
 * Era um quique bem no instante de sair do chão. Aqui a curva começa um tico antes (`PUSH`),
 * com a velocidade que o corpo já tinha, e não quebra.
 */
function airborne(pose: FawnPose, u: number, frame: (u: number) => FawnPose, from: number, to: number, height: number): FawnPose {
  const start = from - PUSH
  if (u <= start || u >= to || height <= 0) return pose
  const yAt = (x: number) => settle(frame(x)).y
  const y0 = yAt(start)
  const v0 = (y0 - yAt(start - 0.01)) / 0.01
  const y1 = yAt(to)
  const mid = lerp(from, to, 0.5)
  const top = Math.max(yAt(from), y1) + height
  // chegando: 45% da velocidade de uma parábola, pra pousar macio
  const v1 = (-0.45 * 2 * (top - y1)) / (to - mid)
  const body = u < mid ? hermite(y0, top, v0 * (mid - start), 0, (u - start) / (mid - start)) : hermite(top, y1, 0, v1 * (to - mid), (u - mid) / (to - mid))
  // no ar ninguém está apoiado: guarda a inclinação de agora e converte a altura do corpo na do
  // casco mais baixo (é o que o settle sabe ler)
  pose.pitch = settle(pose).pitch
  pose.contact = [0, 0]
  pose.lift = Math.max(0, body + lowestFoot(pose, pose.pitch))
  return pose
}

// ---------- passadas ----------
//
// Antes, cada perna seguia uma tabela de ângulos e o casco ia parar onde desse: apoiado, ele
// escorregava no chão. Agora é ao contrário, como na animação de personagem: a passada diz
// quando e onde cada casco pisa, e os ângulos da perna saem disso (cinemática inversa). O casco
// apoiado fica cravado no mesmo ponto do chão enquanto o corpo passa por cima dele.

/** Uma perna dentro da passada, em frações do ciclo e em medidas do esqueleto. */
interface Step {
  /** quando o casco toca o chão e quanto do ciclo ele fica apoiado */
  touch: number
  stance: number
  /** quanto à frente do quadril ele pisa */
  reach: number
  /** quanto a perna encolhe no ar, e quando (menor que 1 = encolhe mais cedo) */
  fold: number
  early: number
}

interface Gait {
  /** quanto o corpo anda por ciclo */
  length: number
  front: [Step, Step]
  hind: [Step, Step]
  /** quanto do ciclo já andou; cresce sempre, e `advance(u + 1) = advance(u) + 1` */
  advance: (u: number) => number
  body: (u: number) => { y: number; pitch: number; spine: number }
}

const frac = (x: number) => x - Math.floor(x)

/** O quadril (ou ombro), em relação ao meio do corpo parado: [altura do chão, frente]. */
function hipAt(gait: Gait, pair: Pair, u: number): [number, number] {
  const { y, pitch, spine } = gait.body(u)
  const v = rotX([0, RIG[pair].y - RIG.pivotY, RIG[pair].z], pitch + spineAt(pair, spine))
  return [RIG.pivotY + y + v[1], v[2]]
}

/** Está pisando em `u`? */
const planted = (step: Step, u: number) => {
  const phase = frac(u - step.touch)
  return phase <= step.stance + 1e-9 || phase >= 1 - 1e-9
}

/** Onde o tornozelo tem que estar em `u`: [altura, frente], em relação ao meio do corpo parado. */
function ankleAt(gait: Gait, pair: Pair, step: Step, u: number): [number, number] {
  const phase = planted(step, u) && frac(u - step.touch) > step.stance + 1e-9 ? 0 : frac(u - step.touch)
  const touch = u - phase
  const onGround = (x: number): [number, number] => [RIG.hoof, RIG[pair].z + step.reach - gait.length * (gait.advance(x) - gait.advance(touch))]
  if (phase <= step.stance + 1e-9) return onGround(u)

  // no ar a perna é do corpo, não do chão: o caminho é em relação ao quadril, saindo e chegando
  // com a velocidade que o casco tinha apoiado (sem tranco)
  const air = 1 - step.stance
  const s = (phase - step.stance) / air
  const lift = touch + step.stance
  const from = onGround(lift)
  const to: [number, number] = [RIG.hoof, RIG[pair].z + step.reach]
  const hip0 = hipAt(gait, pair, lift)
  const hip1 = hipAt(gait, pair, touch + 1)
  const e = 0.004
  const before = onGround(lift - e)
  const hipBefore = hipAt(gait, pair, lift - e)
  const hipAfter = hipAt(gait, pair, touch + 1 + e)
  const after = to[1] - gait.length * (gait.advance(touch + 1 + e) - gait.advance(touch + 1))
  const FOLLOW = 0.6
  const v0 = [0, 1].map((n) => ((from[n] - hip0[n] - (before[n] - hipBefore[n])) / e) * air * FOLLOW)
  const v1 = [(hip1[0] - hipAfter[0]) / e, (after - hipAfter[1] - (to[1] - hip1[1])) / e].map((v) => v * air * FOLLOW)
  const skew = s ** step.early
  const fold = step.fold * 16 * skew * skew * (1 - skew) * (1 - skew)
  const hip = hipAt(gait, pair, u)
  return [hip[0] + hermite(from[0] - hip0[0], to[0] - hip1[0], v0[0], v1[0], s) + fold, hip[1] + hermite(from[1] - hip0[1], to[1] - hip1[1], v0[1], v1[1], s)]
}

/**
 * Cinemática inversa: os ângulos de coxa e canela que levam o tornozelo até `ankle`. São dois
 * ossos, então é a lei dos cossenos. O joelho da frente dobra pra trás e o jarrete pra frente.
 */
function reachWith(pair: Pair, hip: [number, number], ankle: [number, number], turned: number): LegPose {
  const upper = RIG[pair].upper
  const cannon = RIG[pair].lower - RIG.hoof
  const dy = ankle[0] - hip[0]
  const dz = ankle[1] - hip[1]
  // perto de esticar toda, a perna freia em vez de travar: sem isso o joelho dava um estalo
  const longest = upper + cannon
  const soft = longest * 0.975
  const wanted = Math.max(Math.hypot(dy, dz), Math.abs(upper - cannon) + 0.012)
  const far = wanted < soft ? wanted : soft + (longest * 0.998 - soft) * (1 - Math.exp(-(wanted - soft) / (longest * 0.998 - soft)))
  const bend = Math.acos(clamp((far * far - upper * upper - cannon * cannon) / (2 * upper * cannon), -1, 1)) * (pair === 'front' ? 1 : -1)
  return leg(Math.atan2(-dz, -dy) - turned - Math.atan2(cannon * Math.sin(bend), upper + cannon * Math.cos(bend)), bend)
}

/** As quatro pernas e o corpo de uma passada, no instante `u` do ciclo. */
function stride(gait: Gait, u: number): FawnPose {
  const pose = stand()
  const { y, pitch, spine } = gait.body(u)
  pose.pitch = pitch
  pose.spine = spine
  const solve = (pair: Pair) => gait[pair].map((step) => reachWith(pair, hipAt(gait, pair, u), ankleAt(gait, pair, step, u), pitch + spineAt(pair, spine))) as [LegPose, LegPose]
  pose.front = solve('front')
  pose.hind = solve('hind')
  pose.contact = [gait.front.some((s) => planted(s, u)) ? 1 : 0, gait.hind.some((s) => planted(s, u)) ? 1 : 0]
  // com um par apoiado o settle acha a altura pelos cascos (dá a mesma); no ar, vai por aqui
  pose.lift = pose.contact[0] + pose.contact[1] > 0 ? 0 : Math.max(0, y + lowestFoot(pose, pitch))
  return pose
}

// O pulo de filhote (o "bound" de cervo), olhando bicho de verdade:
// 1. agachado, lombo arqueado, as patas de trás embaixo da barriga;
// 2. as da frente saem primeiro, dobrando o joelho; as de trás ficam plantadas e esticam,
//    empurrando o corpo pra cima e pra frente (focinho sobe, a coluna estica);
// 3. no ar: as de trás seguem o embalo pra trás e só então dobram pra baixo do corpo;
// 4. pousa com as da FRENTE (focinho desce) e o corpo passa por cima delas;
// 5. a coluna recolhe, as de trás descem embaixo da barriga e ele já está agachado pro próximo.
// colunas: tempo | inclinação | coluna | pescoço | orelhas | rabo | achatar
const HOP = [
  [0.0, 0.0, 0.3, 0.62, 0.3, 0.15, 0.985],
  [0.1, -0.11, 0.1, 0.56, 0.1, 0.3, 1.0],
  [0.2, -0.17, -0.16, 0.46, -0.2, 0.5, 1.012],
  [0.33, -0.09, -0.2, 0.44, -0.35, 0.62, 1.008],
  [0.47, 0.05, -0.02, 0.5, -0.25, 0.55, 1.0],
  [0.6, 0.15, 0.12, 0.6, 0.1, 0.4, 0.995],
  [0.74, 0.1, 0.32, 0.66, 0.45, 0.3, 0.984],
  [0.88, 0.02, 0.4, 0.66, 0.4, 0.2, 0.98],
  [1.0, 0.0, 0.3, 0.62, 0.3, 0.15, 0.985],
]
/** As patas de trás largam o chão aqui, e as da frente tocam aqui. Entre os dois: voo. */
const HOP_TAKEOFF = 0.2
const HOP_LAND = 0.58
/** Quanto ele anda por pulo na ilha; o palco (planFawn) escolhe a distância em pulos inteiros. */
export const HOP_LENGTH = 0.5

/** A altura do corpo no pulo (0 = em pé): agacha, empurra, voa, amortece e volta a agachar. */
function hopHeight(u: number, height: number): number {
  const CROUCH = -0.034
  const OFF = -0.004
  const DOWN = -0.01
  const LOW = -0.036
  const span = HOP_LAND - HOP_TAKEOFF
  // sai do chão com a velocidade de quem vai subir `height` e cair, até onde a perna consegue
  // empurrar sem o corpo ter que afundar antes (3 vezes a média é o limite da curva cúbica)
  const v = Math.min((4 * height) / span, (3 * (OFF - CROUCH)) / HOP_TAKEOFF)
  if (u < HOP_TAKEOFF) return hermite(CROUCH, OFF, 0, v * HOP_TAKEOFF, u / HOP_TAKEOFF)
  if (u < HOP_LAND) {
    const mid = (HOP_TAKEOFF + HOP_LAND) / 2
    const top = OFF + height
    return u < mid ? hermite(OFF, top, (v * span) / 2, 0, (u - HOP_TAKEOFF) / (mid - HOP_TAKEOFF)) : hermite(top, DOWN, 0, (-v * 0.85 * span) / 2, (u - mid) / (HOP_LAND - mid))
  }
  if (u < 0.78) return hermite(DOWN, LOW, -v * 0.85 * 0.6 * (0.78 - HOP_LAND), 0, (u - HOP_LAND) / (0.78 - HOP_LAND))
  return lerp(LOW, CROUCH, smooth(0.78, 1, u))
}

function hopGait(height: number): Gait {
  return {
    length: HOP_LENGTH / FAWN_SIZE,
    // o lado direito pisa um tiquinho depois e mais atrás: as patas não caem como um carimbo
    front: [
      { touch: 0.58, stance: 0.42, reach: 0.056, fold: 0.066, early: 0.8 },
      { touch: 0.6, stance: 0.405, reach: 0.044, fold: 0.072, early: 0.84 },
    ],
    hind: [
      { touch: 0.78, stance: 0.415, reach: 0.062, fold: 0.05, early: 1.15 },
      { touch: 0.8, stance: 0.4, reach: 0.054, fold: 0.056, early: 1.2 },
    ],
    advance: (u) => Math.floor(u) + hopAdvance(frac(u)),
    body: (u) => {
      const [pitch, spine] = curve(HOP, frac(u), true)
      return { y: hopHeight(frac(u), height), pitch, spine }
    },
  }
}

/**
 * Um pulo (u de 0 a 1): agacha, empurra com as de trás, voa, pousa com as da frente. `height` =
 * quanto o corpo sobe além da linha entre decolar e pousar; `roll` = quanto o corpo tomba pro
 * lado no ar (o peso caindo, que tira o jeito de brinquedo de corda).
 */
export function hopPose(u: number, height: number, roll = 0): FawnPose {
  const x = frac(u)
  const pose = stride(hopGait(height), x)
  const [, , neck, ears, tail, squash] = curve(HOP, x, true)
  const air = clamp((x - HOP_TAKEOFF) / (HOP_LAND - HOP_TAKEOFF), 0, 1)
  pose.roll = roll * 4 * air * (1 - air)
  pose.squash = squash
  // pouso: o pescoço dá um tranco pra baixo e as orelhas batem, um tiquinho depois das patas
  pose.neck = neck + 0.1 * cycleBump(x, 0.68, 0.22)
  const flop = 0.5 * cycleBump(x, 0.7, 0.2)
  pose.ears = [ears - flop, ears * 0.85 - flop * 1.2]
  pose.tail = tail
  return pose
}

/**
 * O feitio de cada pulo da entrada: nenhum sai igual ao outro. Varia a duração, a altura e o
 * lado pra onde o corpo tomba (alternado, como quem troca a perna de apoio). O último é mais
 * baixo e mais curto: ele está chegando, não arrancando.
 *
 * É sorteado com semente, então o mesmo `seed` dá sempre a mesma entrada (dá pra testar).
 */
export function hopShapes(hops: number, seed = 0): { seconds: number; height: number; roll: number }[] {
  const random = rng(hashString(`hop:${seed}:${hops}`))
  return Array.from({ length: hops }, (_, i) => {
    const last = i === hops - 1
    const slow = 0.92 + random() * 0.2
    return {
      seconds: HOP_SECONDS * (last ? 1.1 : slow),
      height: last ? 0.036 + random() * 0.01 : 0.052 + random() * 0.026,
      roll: (i % 2 === 0 ? 1 : -1) * (0.035 + random() * 0.03),
    }
  })
}

/**
 * Quanto do pulo já andou pra frente (0 a 1). A velocidade sobe no empurrão, fica constante no
 * ar (no ar ninguém acelera) e cai depois do pouso, sem nunca zerar: o corpo vem embalado.
 */
const hopSpeed = (u: number) => 0.18 + 0.82 * smooth(0.02, HOP_TAKEOFF, u) - 0.82 * smooth(HOP_LAND, 0.9, u)
const HOP_ADVANCE = (() => {
  const steps = 200
  const table = [0]
  for (let i = 1; i <= steps; i++) table.push(table[i - 1] + hopSpeed((i - 0.5) / steps))
  return table.map((v) => v / table[steps])
})()
function hopAdvance(u: number): number {
  const x = clamp(u, 0, 1) * (HOP_ADVANCE.length - 1)
  const i = Math.min(HOP_ADVANCE.length - 2, Math.floor(x))
  return lerp(HOP_ADVANCE[i], HOP_ADVANCE[i + 1], x - i)
}

export const LOOK_SECONDS = 2.9

/**
 * Parado, olhando pra ela (t em segundos desde o pouso): orelha mexe, cabeça de lado, pisca,
 * rabinho. `from` = a pose em que ele estava (o fim do número que acabou), pra emendar sem pulo.
 * Depois de pastar ele ainda está mastigando; na chegada, levanta uma pata e bate no chão, como
 * cervo faz quando estranha alguma coisa.
 */
export function lookPose(t: number, from: FawnPose = hopPose(1, 0), act?: FawnAct): FawnPose {
  const pose = mixPose(from, stand(), smooth(0, 0.6, t))
  pose.look = smooth(0.15, 0.75, t)
  const alert = smooth(0.2, 0.6, t)
  // cada orelha tem vida própria: uma gira pra escutar o lado enquanto a outra fica na câmera
  pose.ears = [lerp(0.3, 1, alert) - 0.5 * bump(t, 1.75, 0.36), lerp(0.3, 1, alert) - 1.0 * bump(t, 1.1, 0.34) - 0.5 * bump(t, 1.42, 0.22)]
  pose.neck = lerp(pose.neck, 0.36, alert) + 0.012 * Math.sin(t * 2.3)
  pose.headRoll = 0.28 * (smooth(1.4, 1.75, t) - smooth(2.3, 2.65, t))
  pose.blink = Math.min(1, bump(t, 0.95, 0.18) + bump(t, 1.95, 0.18) + bump(t, 2.17, 0.16))
  const wag = bump(t, 2.15, 1.0)
  pose.tail = 0.3 * wag
  pose.tailWag = Math.sin((t - 1.65) * TAU * 4.5) * 0.6 * wag
  if (act === 'pastando') {
    const chew = 1 - smooth(0.9, 1.3, t)
    pose.jaw = [0.16 * chew * Math.sin(t * TAU * 2.1), 0.07 * chew * (1 - Math.cos(t * TAU * 2.1))]
  }
  if (act === 'chegada') {
    // sobe devagar, segura no ar, desce rápido
    const paw = smooth(0.55, 1.05, t) * (1 - smooth(1.36, 1.48, t))
    pose.front = [mixLeg(pose.front[0], leg(-0.62, 1.25), paw), pose.front[1]]
    pose.neck -= 0.05 * paw
  }
  return pose
}

/** O peito enchendo: ofegante logo depois de pular, calmando em uns dois segundos. */
const breathing = (since: number) => Math.sin(TAU * (0.75 * since + 1.5 * (1 - Math.exp(-since * 0.9)))) * (0.55 + 0.45 * Math.exp(-since * 0.8))

// ---------- os números ----------
//
// Depois de chegar e antes de se assustar, ele faz alguma coisa. São quatro, e o jardim nunca
// mostra o mesmo duas vezes seguidas: sem isso, quem abre o jardim cinco vezes no dia vê a
// mesma cena cinco vezes. Todos terminam parado e olhando pra câmera, porque o fim (o susto e
// a corrida pra trás do tronco) é o mesmo pra todos.

export type FawnAct = 'chegada' | 'pastando' | 'sacudida' | 'pulinho'

export const FAWN_ACTS: FawnAct[] = ['chegada', 'pastando', 'sacudida', 'pulinho']

/** Quanto dura cada número e quanto ele fica olhando depois (quem fez mais, olha menos). */
const ACTS: Record<FawnAct, { seconds: number; look: number }> = {
  chegada: { seconds: 0, look: LOOK_SECONDS },
  pastando: { seconds: 3.8, look: 1.6 },
  sacudida: { seconds: 1.6, look: 1.8 },
  pulinho: { seconds: 1.5, look: 1.7 },
}

export const actSeconds = (act: FawnAct) => ACTS[act].seconds
export const lookSeconds = (act: FawnAct) => ACTS[act].look

/** O que ele está fazendo no número, `t` segundos depois de parar. */
export function actPose(act: FawnAct, t: number): FawnPose {
  const seconds = ACTS[act].seconds
  if (act === 'pastando') return grazePose(t, seconds)
  if (act === 'sacudida') return shakePose(t, seconds)
  if (act === 'pulinho') return pronkPose(t, seconds)
  return lookPose(0)
}

/**
 * Pastando, como filhote faz: o pescoço dele não chega no chão com as pernas retas, então ele
 * abre as patas da frente pros lados (e o corpo desce na frente), dobra o pescoço lá na base e
 * aponta o focinho pra grama. Belisca, mastiga mexendo a cabeça, uma orelha vira pra trás
 * escutando e ele levanta a cabeça de uma vez, já atento.
 */
export function grazePose(t: number, seconds: number): FawnPose {
  const down = smooth(0.25, 1.15, t) * (1 - smooth(seconds - 0.65, seconds - 0.05, t))
  // uma pata de cada vez: levanta, abre e apoia (as duas juntas pareciam escorregar)
  const step = (from: number, back: number) => ({
    open: smooth(from, from + 0.3, t) * (1 - smooth(back, back + 0.28, t)),
    up: bump(t, from + 0.15, 0.3) + bump(t, back + 0.14, 0.28),
  })
  const left = step(0.05, seconds - 0.3)
  const right = step(0.35, seconds - 0.6)
  const legs = (left.open + right.open) / 2
  const pose = stand()
  const h = RIG.hindRest
  pose.front = [
    leg(-0.3 * left.open - 0.22 * left.up, 0.5 * left.open + 0.5 * left.up, 0.56 * left.open),
    leg(-0.2 * right.open - 0.22 * right.up, 0.42 * right.open + 0.5 * right.up, -0.52 * right.open),
  ]
  pose.hind = [leg(h.upper + 0.05 * legs, h.lower - 0.08 * legs, 0.05 * legs), leg(h.upper + 0.05 * legs, h.lower - 0.08 * legs, -0.05 * legs)]
  // dois beliscões: a cabeça puxa a grama (sobe um tico e volta), entre eles a mastigação
  const tug = bump(t, 1.75, 0.34) + bump(t, 2.55, 0.34)
  pose.neck = lerp(0.5, 2.62, down) - 0.13 * tug * down
  pose.headPitch = lerp(0, 1.25, down) - 0.2 * tug * down
  pose.spine = 0.3 * down
  pose.sway = 0.08 * Math.sin((t - 1) * 2.4) * smooth(1, 1.5, t) * down
  pose.headRoll = 0.05 * Math.sin((t - 1) * 4.8) * down
  const chew = smooth(1.2, 1.5, t)
  pose.jaw = [0.16 * chew * Math.sin((t - seconds) * TAU * 2.1), 0.07 * chew * (1 - Math.cos((t - seconds) * TAU * 2.1))]
  // uma orelha mexe e vira pra trás (escutando) no meio da refeição
  pose.ears = [lerp(0.3, 0.05, down) + 0.5 * bump(t, 2.1, 0.3), lerp(0.3, -0.2, down) - 0.45 * bump(t, 2.8, 0.55)]
  pose.tail = 0.12 * bump(t, 2, 1.2)
  pose.tailWag = Math.sin(t * TAU * 2.6) * 0.3 * bump(t, 2, 1.4)
  return pose
}

/**
 * Sacudida, do jeito que cachorro e cervo fazem: firma as patas, e a sacudida nasce na cabeça
 * (que gira em volta do focinho), passa pro tronco (que gira em volta da espinha) e termina no
 * rabo. Os cascos ficam plantados: as pernas compensam o giro do tronco no quadril. Antes o
 * tronco inteiro girava com as pernas penduradas e os cascos varriam o chão pros lados.
 */
export function shakePose(t: number, seconds: number): FawnPose {
  const HZ = 6
  const wave = (delay: number) => Math.sin((t - delay) * TAU * HZ)
  const window = (a: number, b: number, c: number, d: number) => smooth(a, b, t) * (1 - smooth(c, d, t))
  const brace = window(0, 0.25, seconds - 0.4, seconds - 0.05)
  const head = window(0.12, 0.3, 0.8, 1.05)
  const body = window(0.25, 0.45, 0.95, 1.2)
  const tail = window(0.4, 0.6, 1.1, 1.35)
  const pose = stand()
  const h = RIG.hindRest
  pose.roll = 0.1 * body * wave(0.06)
  // a perna gira o contrário do tronco (o casco fica onde estava) e abre um tico pra firmar
  const counter = -pose.roll * 0.92
  pose.front = [leg(0, 0, counter + 0.05 * brace), leg(0, 0, counter - 0.05 * brace)]
  pose.hind = [leg(h.upper, h.lower, counter + 0.05 * brace), leg(h.upper, h.lower, counter - 0.05 * brace)]
  pose.neck = 0.5 + 0.18 * brace
  pose.headPitch = 0.1 * brace
  pose.headRoll = 0.5 * head * wave(0)
  pose.sway = 0.12 * head * wave(0.02)
  // a orelha é mais leve que a cabeça: chicoteia atrasada
  pose.ears = [0.25 - 1.0 * head * Math.abs(wave(0.035)), 0.25 - 1.0 * head * Math.abs(wave(0.055))]
  pose.tail = 0.4 * tail
  pose.tailWag = 1.0 * tail * wave(0.14)
  pose.squash = 1 - 0.02 * brace
  // o couro é solto: gira mais que o osso e chega atrasado
  pose.skin = 0.26 * body * wave(0.1)
  // olho fechado enquanto a cabeça sacode, e uma piscada no fim
  pose.blink = Math.min(1, head * 1.3 + bump(t, 1.3, 0.16))
  return pose
}

// colunas: tempo (s) | frente (coxa, canela) | trás (coxa, canela) | pescoço | orelhas | rabo | achatar
const PRONK = [
  [0.0, 0, 0, 0.38, -0.46, 0.5, 0.3, 0, 1],
  [0.24, 0.06, 0.26, 0.2, -0.92, 0.62, 0.15, 0.2, 0.96], // agacha (as quatro dobram)
  [0.36, -0.04, 0.02, 0.32, -0.22, 0.42, 0.5, 0.45, 1.02], // estica as quatro de uma vez
  [0.5, -0.15, 0.1, 0.22, -0.32, 0.34, 0.95, 0.6, 1.01], // no ar de pernas duras, um tico pra baixo do corpo
  [0.63, -0.03, 0.03, 0.32, -0.24, 0.42, 0.75, 0.5, 1.0], // toca as quatro juntas
  [0.73, 0.07, 0.3, 0.18, -0.9, 0.6, -0.15, 0.3, 0.96], // amortece (orelhas batem)
  [0.85, -0.04, 0.02, 0.32, -0.22, 0.44, 0.45, 0.45, 1.02], // de novo, mais baixinho
  [0.96, -0.12, 0.08, 0.24, -0.3, 0.38, 0.85, 0.5, 1.01],
  [1.07, -0.03, 0.03, 0.32, -0.24, 0.44, 0.6, 0.4, 1.0],
  [1.17, 0.05, 0.24, 0.22, -0.82, 0.58, -0.05, 0.25, 0.97],
  [1.5, 0, 0, 0.38, -0.46, 0.5, 0.3, 0, 1],
]
const PRONK_AIR: [number, number, number][] = [
  [0.36, 0.63, 0.095],
  [0.85, 1.07, 0.066],
]

function pronkFrame(t: number): FawnPose {
  const [fu, fl, hu, hl, neck, ears, tail, squash] = curve(PRONK, t)
  const pose = stand()
  pose.front = [leg(fu, fl), leg(fu, fl)]
  pose.hind = [leg(hu, hl), leg(hu, hl)]
  const grounded = PRONK_AIR.reduce((c, [a, b]) => c - smooth(a - 0.03, a, t) + smooth(b, b + 0.03, t), 1)
  pose.contact = [grounded, grounded]
  pose.neck = neck
  pose.ears = [ears, ears * 0.9]
  pose.tail = tail
  pose.squash = squash
  return pose
}

/** Pulinho: dois pulos no lugar com as quatro patas juntas e duras — o "pronk" que filhote faz à toa. */
export function pronkPose(t: number, seconds: number): FawnPose {
  let pose = pronkFrame(t)
  for (const [a, b, height] of PRONK_AIR) pose = airborne(pose, t, pronkFrame, a, b, height)
  // o corpo balança um pouco de lado e o rabo abana, sumindo no fim
  const calm = 1 - smooth(seconds - 0.35, seconds, t)
  pose.roll = 0.04 * Math.sin(t * 3.1) * calm * smooth(0.2, 0.5, t)
  pose.tailWag = 0.4 * Math.sin(t * TAU * 3) * calm * smooth(0.3, 0.6, t)
  return pose
}

export const STARTLE_SECONDS = 0.34

/** O susto (u de 0 a 1): congela esticado um instante, orelhas duras, rabo sobe, e agacha pra arrancar. */
export function startlePose(u: number, from: FawnPose = lookPose(LOOK_SECONDS)): FawnPose {
  const crouch = hopPose(0.02, 0)
  const k = smooth(0.3, 1, u)
  const pose = mixPose(from, crouch, 0.85 * k)
  const jolt = smooth(0, 0.3, u)
  pose.look = from.look * (1 - smooth(0.3, 0.95, u))
  pose.ears = [lerp(from.ears[0], 1.25, jolt), lerp(from.ears[1], 1.25, jolt)]
  pose.neck = lerp(from.neck, 0.16, bump(u, 0.35, 0.7)) + 0.25 * smooth(0.6, 1, u)
  pose.tail = lerp(from.tail, 1, smooth(0.1, 0.8, u))
  pose.headRoll = from.headRoll * (1 - jolt)
  pose.sway = 0
  return pose
}

/**
 * Galope de cervo: as de trás pisam uma depois da outra, o corpo estica e voa um instante, as da
 * frente pisam, a coluna recolhe e ele voa de novo, encolhido. O rabo branco fica em pé.
 */
const GALLOP: Gait = {
  length: 0.66,
  hind: [
    { touch: 0, stance: 0.24, reach: 0.1, fold: 0.05, early: 0.95 },
    { touch: 0.09, stance: 0.24, reach: 0.085, fold: 0.058, early: 0.95 },
  ],
  front: [
    { touch: 0.53, stance: 0.24, reach: 0.082, fold: 0.07, early: 0.85 },
    { touch: 0.42, stance: 0.24, reach: 0.092, fold: 0.062, early: 0.85 },
  ],
  advance: (u) => u,
  body: (u) => ({
    y: -0.036 + 0.012 * Math.cos(TAU * (u - 0.88)) + 0.004 * Math.cos(2 * TAU * (u - 0.38)),
    pitch: 0.085 * Math.sin(TAU * (u - 0.35)),
    spine: 0.06 + 0.28 * Math.cos(TAU * (u - 0.9)),
  }),
}

/** Quanto chão o galope cobre por passada, na ilha: a fuga conta passadas pela distância. */
export const GALLOP_LENGTH = GALLOP.length * FAWN_SIZE

/** Galope (`cycle` = passadas desde o começo): corpo baixo, pescoço esticado, rabo branco em pé. */
export function gallopPose(cycle: number): FawnPose {
  const pose = stride(GALLOP, cycle)
  // a cabeça compensa o corpo: estica quando ele estica, recolhe quando ele recolhe
  pose.neck = 0.94 - 0.11 * Math.cos(TAU * (cycle - 0.9))
  pose.headPitch = 0.06 - 0.05 * Math.sin(TAU * (cycle - 0.35))
  pose.ears = [-1 + 0.1 * Math.sin(TAU * cycle), -1 + 0.1 * Math.sin(TAU * cycle + 0.6)]
  pose.tail = 1
  pose.tailWag = 0.25 * Math.sin(TAU * cycle)
  return pose
}

// ---------- linha do tempo ----------

/** Espera a cena abrir (e quem está vendo olhar pra ela) antes de ele aparecer. */
export const WAIT_SECONDS = 1.2
/** Um pulo. Com a altura do hopShapes, ele cai na velocidade de quem tem peso (antes, 3 vezes isso). */
export const HOP_SECONDS = 0.6
const FLEE_SPEED = 2.6
const FLEE_RAMP = 0.3

export type FawnPhase = 'wait' | 'enter' | 'act' | 'look' | 'startle' | 'flee'

/** O que vai acontecer nesta aparição: qual número e a semente da variação dos pulos. */
export interface FawnShow {
  act: FawnAct
  seed: number
}

const DEFAULT_SHOW: FawnShow = { act: 'chegada', seed: 0 }

/** O último número mostrado, pra não repetir na vez seguinte. Vive só nesta aba. */
let lastAct: FawnAct | null = null

/**
 * Sorteia a aparição da vez, nunca repetindo o número anterior: o jardim abre várias vezes por
 * dia e a mesma cena duas vezes seguidas entrega o truque.
 */
export function nextShow(random: () => number = Math.random): FawnShow {
  const options = FAWN_ACTS.filter((a) => a !== lastAct)
  const act = options[Math.min(options.length - 1, Math.floor(random() * options.length))]
  lastAct = act
  return { act, seed: Math.floor(random() * 1e9) }
}

export interface FawnMoment {
  phase: FawnPhase
  pose: FawnPose
  /** entrada: 0 = onde ele aparece, 1 = onde ele para */
  travel: number
  /** entrada: 0 = virado pro caminho, 1 = já virado pra pose de parar */
  turn: number
  /** tamanho (ele "brota" no primeiro instante) */
  scale: number
  /** susto: 0 a 1 */
  startle: number
  /** fuga: distância já corrida */
  fled: number
}

/** Quanto tempo a entrada inteira leva (cada pulo tem a sua duração). */
export function enterSeconds(hops: number, seed = 0): number {
  return hopShapes(hops, seed).reduce((sum, hop) => sum + hop.seconds, 0)
}

/** O que o cervinho está fazendo `t` segundos depois de a cena abrir. */
export function fawnMoment(t: number, hops: number, show: FawnShow = DEFAULT_SHOW): FawnMoment {
  const base = { travel: 1, turn: 1, scale: 1, startle: 0, fled: 0 }
  let tau = t - WAIT_SECONDS
  if (tau < 0) return { ...base, phase: 'wait', pose: hopPose(0, 0), travel: 0, turn: 0, scale: 0 }

  const shapes = hopShapes(hops, show.seed)
  const enter = shapes.reduce((sum, hop) => sum + hop.seconds, 0)
  if (tau < enter) {
    // acha em qual pulo ele está (as durações são diferentes) e quanto já andou dele
    let i = 0
    let start = 0
    while (i < hops - 1 && start + shapes[i].seconds <= tau) start += shapes[i++].seconds
    const hop = shapes[i]
    const u = clamp((tau - start) / hop.seconds, 0, 1)
    const last = i === hops - 1
    // aparece passando um pouco do tamanho e volta
    const k = Math.min(1, tau / 0.3)
    const pop = 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2
    return {
      ...base,
      phase: 'enter',
      pose: hopPose(u, hop.height, hop.roll),
      travel: (i + hopAdvance(u)) / hops,
      turn: last ? smooth(0.15, 0.9, u) : 0,
      scale: pop,
    }
  }
  tau -= enter
  const breath = breathing(tau)
  const alive = (pose: FawnPose): FawnPose => ({ ...pose, breath })

  const act = actSeconds(show.act)
  // o número começa do agachado em que o último pulo pousou, sem pular pra pose dele
  if (tau < act) return { ...base, phase: 'act', pose: alive(mixPose(hopPose(1, 0), actPose(show.act, tau), smooth(0, 0.4, tau))) }
  tau -= act

  // o olhar emenda na pose em que o número terminou, pra cabeça não dar um pulo
  const after = act > 0 ? actPose(show.act, act) : hopPose(1, 0)
  const look = lookSeconds(show.act)
  if (tau < look) return { ...base, phase: 'look', pose: alive(lookPose(tau, after, show.act)) }
  tau -= look

  const looking = lookPose(look, after, show.act)
  if (tau < STARTLE_SECONDS) {
    const u = tau / STARTLE_SECONDS
    return { ...base, phase: 'startle', pose: alive(startlePose(u, looking)), startle: u }
  }
  tau -= STARTLE_SECONDS
  // arranca: a velocidade sobe em FLEE_RAMP segundos e depois fica constante
  const fled = tau < FLEE_RAMP ? (FLEE_SPEED * tau * tau) / (2 * FLEE_RAMP) : FLEE_SPEED * (tau - FLEE_RAMP / 2)
  // a perna gira pelo chão que passou, não pelo relógio: arrancando devagar o casco não patina
  const gallop = gallopPose(0.06 + fled / GALLOP_LENGTH)
  return { ...base, phase: 'flee', pose: mixPose(startlePose(1, looking), gallop, smooth(0, 0.18, tau)), startle: 1, fled }
}

// ---------- por onde ele anda ----------

export interface FawnPlan {
  /** onde ele aparece e onde ele para pra olhar */
  start: Vec2
  stop: Vec2
  hops: number
  /** pra onde o corpo aponta na entrada e na parada (0 = +z, cresce pro +x) */
  enterHeading: number
  stopHeading: number
  /** direção (no chão) da árvore pra câmera usada no plano */
  toCamera: Vec2
  /** o número desta aparição e a semente da variação dos pulos */
  show: FawnShow
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z)

/** Distância do ponto `p` ao segmento a-b. */
function segmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const k = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1)
  return Math.hypot(p.x - (a.x + dx * k), p.z - (a.z + dz * k))
}

/**
 * Escolhe o palco: ele para ao lado da árvore (do lado com mais espaço, sem nada na frente
 * tapando a visão da câmera) e chega pulando de mais longe, do mesmo lado.
 * `toCamera` = direção unitária, no chão, da árvore pra câmera. `obstacles` = plantas e placa.
 * `show` = qual número ele vai fazer; sem isso, sorteia um (sem repetir o da vez passada).
 */
export function planFawn(tree: Vec2, toCamera: Vec2, radius: number, obstacles: Vec2[], show: FawnShow = nextShow()): FawnPlan {
  const right = { x: toCamera.z, z: -toCamera.x }
  const at = (a: number, b: number): Vec2 => ({ x: tree.x + right.x * a + toCamera.x * b, z: tree.z + right.z * a + toCamera.z * b })

  let best = { stop: at(0.95, 0.45), side: 1, score: -Infinity }
  for (const side of [1, -1]) {
    for (const a of [0.95, 1.1, 0.8, 1.25]) {
      for (const b of [0.45, 0.25, 0.7]) {
        const stop = at(side * a, b)
        const inside = Math.hypot(stop.x, stop.z) / radius
        if (inside > 0.8) continue
        const sight = { x: stop.x + toCamera.x * 5, z: stop.z + toCamera.z * 5 }
        const near = obstacles.reduce((min, o) => Math.min(min, dist(o, stop)), 9)
        const view = obstacles.reduce((min, o) => Math.min(min, segmentDistance(o, stop, sight)), 9)
        const score = Math.min(near, 0.7) + Math.min(view, 0.5) - 0.15 * Math.abs(a - 0.95) - 0.1 * Math.abs(b - 0.45) - 0.2 * inside
        if (score > best.score) best = { stop, side, score }
      }
    }
  }
  const { stop, side } = best

  // de onde ele vem: de mais longe, pelo mesmo lado, pelo caminho mais livre
  const base = Math.atan2(right.x * side, right.z * side)
  let entry = { start: stop, length: 0, score: -Infinity }
  for (const turn of [0, 0.3, -0.3, 0.6, -0.6]) {
    const dir = { x: Math.sin(base + turn), z: Math.cos(base + turn) }
    // até onde dá pra ir nessa direção sem sair da ilha
    let length = 2.1
    while (length > 0.6 && Math.hypot(stop.x + dir.x * length, stop.z + dir.z * length) > radius * 0.88) length -= 0.1
    // em pulos inteiros: com o pulo do tamanho certo, o casco apoiado não escorrega
    if (length >= 2 * HOP_LENGTH) length = Math.floor(length / HOP_LENGTH + 1e-6) * HOP_LENGTH
    const start = { x: stop.x + dir.x * length, z: stop.z + dir.z * length }
    const clear = [tree, ...obstacles].reduce((min, o) => Math.min(min, segmentDistance(o, start, stop)), 9)
    const score = Math.min(clear, 0.45) + length * 0.3 - Math.abs(turn) * 0.1
    if (score > entry.score) entry = { start, length, score }
  }

  const enterHeading = Math.atan2(stop.x - entry.start.x, stop.z - entry.start.z)
  // para de lado pra câmera, um pouco virado pra ela (três quartos)
  const stopHeading = enterHeading + clamp(wrapAngle(Math.atan2(toCamera.x, toCamera.z) - enterHeading), -0.4, 0.4)
  return {
    start: entry.start,
    stop,
    hops: clamp(Math.round(entry.length / HOP_LENGTH), 2, 5),
    enterHeading,
    stopHeading,
    toCamera,
    show,
  }
}

/** Ângulo entre -π e π. */
export function wrapAngle(angle: number): number {
  return angle - TAU * Math.round(angle / TAU)
}

/** Vai de um ângulo a outro pelo caminho mais curto. */
export function lerpAngle(from: number, to: number, k: number): number {
  return from + wrapAngle(to - from) * k
}

/** Quanto o cervinho (em tamanho 1) precisa passar da linha do tronco pra estar todo escondido. */
export const HIDDEN_PAST = 0.3

export interface FleePath {
  /** lado em que ele está quando arranca (+1 ou -1, no eixo "a") */
  side: number
  length: number
  /** ponto do caminho depois de correr `distance`: posição (a, b) e direção (da, db) */
  at: (distance: number) => { a: number; b: number; da: number; db: number; done: boolean }
}

/**
 * Caminho da fuga, em coordenadas relativas à câmera com a árvore na origem: "a" cresce pro
 * lado, "b" cresce em direção à câmera. Sai de (a0, b0), dá a volta por trás do tronco e
 * termina do outro lado (onde ele já não é desenhado).
 */
export function fleePath(a0: number, b0: number): FleePath {
  const side = a0 >= 0 ? 1 : -1
  const p0 = { a: a0, b: b0 }
  // o ponto de controle fica bem atrás: mesmo saindo da frente da árvore, a curva dá a volta
  // e cruza a linha do tronco longe dele (o tronco alarga na base)
  const c = { a: side * Math.max(0.6, Math.abs(a0) * 0.65), b: -0.68 }
  const p1 = { a: -side * 0.8, b: -0.46 }
  const point = (t: number) => {
    const u = 1 - t
    return {
      a: u * u * p0.a + 2 * u * t * c.a + t * t * p1.a,
      b: u * u * p0.b + 2 * u * t * c.b + t * t * p1.b,
      da: 2 * u * (c.a - p0.a) + 2 * t * (p1.a - c.a),
      db: 2 * u * (c.b - p0.b) + 2 * t * (p1.b - c.b),
    }
  }
  // tabela de comprimento: a curva não anda na mesma velocidade que o parâmetro t
  const STEPS = 32
  const lengths = [0]
  let previous = point(0)
  for (let i = 1; i <= STEPS; i++) {
    const p = point(i / STEPS)
    lengths.push(lengths[i - 1] + Math.hypot(p.a - previous.a, p.b - previous.b))
    previous = p
  }
  const length = lengths[STEPS]
  return {
    side,
    length,
    at: (distance) => {
      const d = clamp(distance, 0, length)
      let i = 1
      while (i < STEPS && lengths[i] < d) i++
      const span = lengths[i] - lengths[i - 1] || 1
      const t = (i - 1 + (d - lengths[i - 1]) / span) / STEPS
      return { ...point(t), done: distance >= length }
    },
  }
}
