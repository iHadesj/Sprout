// O cervinho da surpresa: quando o jardim abre, um filhote chega pulando, para ao lado da
// árvore velha, olha pra quem está vendo e, de repente, corre pra trás do tronco e some.
//
// O sumiço é o truque de filme: ele passa por trás da árvore e não sai do outro lado. Pra
// funcionar de qualquer ângulo, existe um plano invisível que passa pela câmera e pelo meio do
// tronco; o que estiver do lado "de lá" desse plano não é desenhado. Como a borda do plano fica
// sempre escondida atrás do tronco, ninguém vê o corte. O caminho da fuga também é calculado em
// relação à câmera (ver fleePath no fawnMotion.ts).
//
// É cenário: não está no banco e não mexe em sessão nem em planta.
import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from 'react'
import { createPortal, useFrame, useThree } from '@react-three/fiber'
import { Group, SkinnedMesh, Vector3 } from 'three'
import type { FacetMaterial } from './facetMaterial'
import { EYE_SIZE, FACE, fawnGeometry } from './fawnGeometry'
import { FAWN_SIZE, fawnMoment, fleePath, HIDDEN_PAST, lerpAngle, settle, wrapAngle, type FawnPlan, type FawnPose, type FleePath, type Vec2 } from './fawnMotion'
import { applyPose, buildBones, type FawnExtras, type FawnLook } from './fawnSkeleton'
import type { IslandShape } from './islandGeometry'
import { clamp, lerp } from './random'
import { Spring } from './spring'
import { useFawnMaterials } from './useFawnMaterials'

const SIZE = FAWN_SIZE

export interface FawnHandle {
  root: Group | null
  /**
   * aplica a pose; `look` = pra onde a cabeça vira pra achar a câmera (em relação ao corpo);
   * `extras` = o mouse e o que balança por inércia, somados por cima (o roteiro não muda)
   */
  apply: (pose: FawnPose, look: FawnLook, extras?: FawnExtras) => void
}

interface FawnModelProps {
  snowy?: boolean
  ref: Ref<FawnHandle>
  material: FacetMaterial
  eyeMaterial: FacetMaterial
  noseMaterial: FacetMaterial
}

/** O boneco: uma pele só presa aos ossos, e os olhos (que piscam) pendurados na cabeça. */
export function FawnModel({ ref, material, eyeMaterial, noseMaterial, snowy = false }: FawnModelProps) {
  const root = useRef<Group>(null)
  const lids = useRef<(Group | null)[]>([])
  const { eye, lid, nose } = fawnGeometry(snowy)
  const { bones, mesh } = useMemo(() => {
    const bones = buildBones()
    const mesh = new SkinnedMesh(fawnGeometry(snowy).body, material)
    mesh.add(bones.bone.body)
    mesh.bind(bones.skeleton)
    mesh.castShadow = true
    // a caixa da pele parada não serve pro bicho pulando: ele sumiria na beira da tela
    mesh.frustumCulled = false
    // o mouse testa as duas formas simples abaixo, em vez dos milhares de triângulos da pele
    mesh.raycast = () => {}
    return { bones, mesh }
  }, [material, snowy])
  useEffect(() => () => bones.skeleton.dispose(), [bones])

  useImperativeHandle(
    ref,
    () => ({
      get root() {
        return root.current
      },
      apply(pose, look, extras) {
        applyPose(bones, pose, look, extras)
        lids.current.forEach((g) => g && (g.rotation.z = lerp(0.72, -0.5, pose.blink)))
      },
    }),
    [bones],
  )

  return (
    <group ref={root} name="fawn" visible={false}>
      <primitive object={mesh} />
      {createPortal(
        <>
          {[1, -1].map((side, i) => (
            <group key={side} position={[FACE.eye.x * side, FACE.eye.y, FACE.eye.z]} scale={[side, 1, 1]}>
              <group rotation={[0, FACE.eyeTurn, 0]}>
                <mesh geometry={eye} material={eyeMaterial} raycast={skip} />
                <group scale={EYE_SIZE}>
                  <group ref={(g) => void (lids.current[i] = g)}>
                    <mesh geometry={lid} material={material} raycast={skip} />
                  </group>
                </group>
              </group>
            </group>
          ))}
          {nose && <mesh geometry={nose} material={noseMaterial} raycast={skip} />}
          <mesh position={[0, 0.04, 0.03]} visible={false}>
            <sphereGeometry args={[0.075, 8, 6]} />
          </mesh>
        </>,
        bones.bone.head,
      )}
      {createPortal(
        <mesh rotation={[Math.PI / 2, 0, 0]} visible={false}>
          <capsuleGeometry args={[0.075, 0.2, 2, 8]} />
        </mesh>,
        bones.bone.body,
      )}
    </group>
  )
}

const skip = () => {}

interface FawnProps {
  snowy: boolean
  plan: FawnPlan
  /** onde está a árvore velha */
  tree: Vec2
  heightAt: IslandShape['heightAt']
  /** chamado quando ele some atrás da árvore */
  onDone: () => void
  /** o mouse pode mexer com ele (cena viva e fora do foco) */
  touchable?: boolean
}

/** Uma orelha tremendo: rápida, amortecida em ~0,6 s; antes de começar e depois, parada
 *  (fora da janela não calcula: sin(Infinity) é NaN, e a orelha sumiria). */
function flickAt(t: number): number {
  return t < 0 || t > 1 ? 0 : Math.sin(t * 42) * Math.exp(-t * 6) * 0.5
}

/** O mouse em cima dele: há quanto tempo o tremelique começou, se ainda está em cima e de que lado. */
interface Touch {
  since: number
  over: boolean
  side: number
  tilt: number
}

/**
 * O que balança sozinho: orelha, ponta do rabo e guizo são leves e ficam pra trás quando o corpo
 * arranca, e passam do ponto quando ele para. Cada um é uma mola empurrada pela aceleração do
 * corpo. É o que faz o movimento terminar macio em vez de parar de uma vez.
 */
class Drag {
  private readonly ears = [new Spring(0, { stiffness: 260, damping: 15 }), new Spring(0, { stiffness: 225, damping: 14 })]
  private readonly tail = [new Spring(0, { stiffness: 170, damping: 12 }), new Spring(0, { stiffness: 170, damping: 11 })]
  private readonly bell = [new Spring(0, { stiffness: 120, damping: 4.5 }), new Spring(0, { stiffness: 120, damping: 4.5 })]
  private y = 0
  private vy = 0
  private turn = 0
  private spin = 0
  private started = false
  private readonly out = { ears: [0, 0] as [number, number], tail: [0, 0] as [number, number], bell: [0, 0] as [number, number], tilt: 0 }

  /** Mais um quadro: `y` = altura do corpo, `heading` = pra onde ele aponta. */
  step(y: number, heading: number, touch: Touch, delta: number): FawnExtras {
    const dt = Math.max(delta, 1 / 240)
    // a velocidade é alisada: a diferença entre dois quadros treme quando o quadro atrasa
    const smoothing = 1 - Math.exp(-dt * 30)
    const v = this.started ? this.vy + ((y - this.y) / dt - this.vy) * smoothing : 0
    const push = clamp((v - this.vy) / dt, -30, 30)
    const spin = this.started ? this.spin + (wrapAngle(heading - this.turn) / dt - this.spin) * smoothing : 0
    this.started = true
    this.y = y
    this.vy = v
    this.turn = heading
    this.spin = spin

    touch.since += delta
    touch.tilt += ((touch.over ? 0.22 * touch.side : 0) - touch.tilt) * (1 - Math.exp(-delta * 8))
    const { ears, tail, bell, out } = this
    out.ears[0] = clamp(ears[0].step(push * -0.02, delta), -0.5, 0.5) + flickAt(touch.since)
    out.ears[1] = clamp(ears[1].step(push * -0.022, delta), -0.5, 0.5) + 0.7 * flickAt(touch.since - 0.08)
    out.tail[0] = clamp(tail[0].step(push * -0.03, delta), -0.6, 0.6)
    out.tail[1] = clamp(tail[1].step(spin * 0.12, delta), -0.6, 0.6)
    out.bell[0] = clamp(bell[0].step(push * 0.035, delta), -0.9, 0.9)
    out.bell[1] = clamp(bell[1].step(spin * 0.2 + push * 0.01, delta), -0.9, 0.9)
    out.tilt = touch.tilt
    return out
  }

  /** Quanto ele se deita na curva, como quem corre de verdade. */
  get lean() {
    return clamp(-this.spin * 0.045, -0.2, 0.2)
  }
}

export function Fawn({ plan, tree, heightAt, onDone, snowy, touchable = false }: FawnProps) {
  const model = useRef<FawnHandle>(null)
  const { plane, coat, eye, nose } = useFawnMaterials()
  const camera = useThree((s) => s.camera)
  const state = useRef({ t: 0, hold: false, hops: plan.hops, act: plan.show.act, done: false, heading: plan.enterHeading, look: { yaw: 0, pitch: 0 }, flee: null as FleePath | null, x: plan.start.x, z: plan.start.z })
  const scratch = useMemo(() => ({ cam: new Vector3(), normal: new Vector3(), point: new Vector3() }), [])
  const touch = useRef<Touch>({ since: Infinity, over: false, side: 1, tilt: 0 })
  const drag = useMemo(() => new Drag(), [])

  useEffect(() => {
    // em desenvolvimento: dá pra parar o tempo e conferir cada momento (testes E2E)
    if (!import.meta.env.DEV) return
    const s = state.current
    window.__sproutFawn = s
    return () => {
      if (window.__sproutFawn === s) window.__sproutFawn = undefined
    }
  }, [])

  useFrame((_, delta) => {
    const s = state.current
    const root = model.current?.root
    if (!root?.parent || s.done) return
    if (!s.hold) s.t += Math.min(delta, 0.05) // quadro travado (aba voltando) não pula a cena
    const now = fawnMoment(s.t, plan.hops, plan.show)
    if (now.phase === 'wait') return
    root.visible = true

    // a câmera vista de dentro da ilha (que flutua e balança)
    const cam = root.parent.worldToLocal(scratch.cam.copy(camera.position))
    const away = Math.hypot(cam.x - tree.x, cam.z - tree.z)
    const toCam = away > 1e-3 ? { x: (cam.x - tree.x) / away, z: (cam.z - tree.z) / away } : plan.toCamera
    const right = { x: toCam.z, z: -toCam.x }

    if (now.phase !== 'startle' && now.phase !== 'flee') {
      s.x = lerp(plan.start.x, plan.stop.x, now.travel)
      s.z = lerp(plan.start.z, plan.stop.z, now.travel)
      s.heading = lerpAngle(plan.enterHeading, plan.stopHeading, now.turn)
    } else {
      // susto e fuga: o caminho é fixado em relação à câmera no instante do susto
      s.flee ??= fleePath((s.x - tree.x) * right.x + (s.z - tree.z) * right.z, (s.x - tree.x) * toCam.x + (s.z - tree.z) * toCam.z)
      const p = s.flee.at(now.fled)
      const goal = Math.atan2(right.x * p.da + toCam.x * p.db, right.z * p.da + toCam.z * p.db)
      if (now.phase === 'startle') {
        // no susto ele só começa a virar pro lado da fuga
        s.heading = lerpAngle(plan.stopHeading, goal, 0.45 * now.startle)
      } else {
        s.x = tree.x + right.x * p.a + toCam.x * p.b
        s.z = tree.z + right.z * p.a + toCam.z * p.b
        s.heading = lerpAngle(s.heading, goal, 1 - Math.exp(-delta * 16))
        // já atrás da árvore: liga o corte. Fica desenhado só o lado de onde ele veio.
        if (p.b < 0) {
          scratch.normal.set(right.x * s.flee.side, 0, right.z * s.flee.side)
          scratch.point.set(tree.x, 0, tree.z)
          plane.setFromNormalAndCoplanarPoint(scratch.normal, scratch.point).applyMatrix4(root.parent.matrixWorld)
        }
        if (p.done || p.a * s.flee.side < -HIDDEN_PAST * SIZE) {
          s.done = true
          root.visible = false
          onDone()
          return
        }
      }
    }

    const ground = heightAt(s.x, s.z)
    const squash = now.pose.squash
    const wide = SIZE * now.scale / Math.sqrt(squash)
    root.position.set(s.x, ground, s.z)
    root.scale.set(wide, SIZE * now.scale * squash, wide)

    // pra onde a cabeça precisa virar pra olhar pra câmera
    const dx = cam.x - s.x
    const dz = cam.z - s.z
    const yaw = clamp(wrapAngle(Math.atan2(dx, dz) - s.heading), -1.75, 1.75)
    const pitch = clamp(-Math.atan2(cam.y - (ground + 0.4 * SIZE), Math.hypot(dx, dz)) * 0.7, -0.45, 0.2)
    const k = 1 - Math.exp(-delta * 10)
    s.look.yaw += (yaw - s.look.yaw) * k
    s.look.pitch += (pitch - s.look.pitch) * k
    const body = settle(now.pose).y + ground / SIZE
    model.current?.apply(now.pose, s.look, drag.step(body, s.heading, touch.current, delta))
    root.rotation.set(0, s.heading, now.phase === 'flee' ? drag.lean : 0, 'YXZ')
  })

  return (
    <group
      onPointerOver={(event) => {
        const t = touch.current
        if (!touchable || event.pointerType !== 'mouse' || !model.current?.root?.visible) return
        event.stopPropagation()
        // de que lado do focinho o mouse chegou: a cabeça tomba pra lá
        const local = model.current.root.worldToLocal(scratch.point.copy(event.point))
        t.side = local.x >= 0 ? 1 : -1
        // um tremelique por chegada (passar e voltar rápido não fica tremendo sem parar)
        if (t.since > 0.6) t.since = 0
        t.over = true
      }}
      onPointerOut={() => {
        touch.current.over = false
      }}
    >
      <FawnModel ref={model} material={coat} eyeMaterial={eye} noseMaterial={nose} snowy={snowy} />
    </group>
  )
}
