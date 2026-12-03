// Presentes de amigos na cena: a mão que desce do céu com o regador e rega a ilha, os
// corações facetados que sobem da ilha (poucos e grandes, ou uma nuvem quando são muitos), os
// fogos dos aplausos e a sementinha do "bora focar" (os dois últimos em CheerEffects).
// Só enfeite: nada aqui mexe nas plantas (o verde que volta e a seca que rebrota vêm do banco,
// e quem chama decide a hora, com o WATER_LANDS_MS). Quem chama troca o `id` pra tocar de novo.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  Color,
  CustomBlending,
  DstColorFactor,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  ZeroFactor,
} from 'three'
import { Fireworks, SeedCall } from './CheerEffects'
import { createFacetMaterial } from './facetMaterial'
import { WATER_ARRIVE_S, WATER_LEAVE_S, WATER_POUR_S, WATER_TILT_S, WATER_TOTAL_S } from './giftTiming'
import { dropGeometry, SPOUT_TIP, wateringCanGeometry } from './gifts'
import { heartGeometry } from './heart'
import type { IslandShape } from './islandGeometry'
import { clamp, rng } from './random'
import { CAN_OFFSET, gloveGeometry, sleeveGeometry, wetSpotGeometry } from './wateringHand'

export interface GiftShow {
  /** muda a cada vez que é pra tocar (de novo) */
  id: number
  water: boolean
  hearts: number
  /** aplausos recebidos: viram fogos de artifício */
  claps?: number
  /** alguém chamou pra focar */
  seed?: boolean
}

/** No máximo isto de corações na tela: 999 vira uma nuvem densa sem travar o celular. */
const MAX_HEARTS = 160
const TAU = Math.PI * 2

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}
const easeOut = (x: number) => 1 - (1 - clamp(x, 0, 1)) ** 3
const easeIn = (x: number) => clamp(x, 0, 1) ** 3

interface GiftEffectsProps {
  show: GiftShow
  radius: number
  motion: boolean
  /** altura do chão da ilha: a água bate nele (e molha a terra) em vez de atravessar */
  heightAt: IslandShape['heightAt']
  /** cor do jardim: o punho da luva */
  color: string
}

export function GiftEffects({ show, radius, motion, heightAt, color }: GiftEffectsProps) {
  return (
    <group name="gift-effects">
      {show.water && <WateringHand key={`w${show.id}`} radius={radius} motion={motion} heightAt={heightAt} color={color} />}
      {show.hearts > 0 && <HeartCloud key={`h${show.id}`} count={show.hearts} radius={radius} motion={motion} delay={show.water ? 4.2 : 0} />}
      {!!show.claps && <Fireworks key={`c${show.id}`} count={show.claps} radius={radius} delay={(show.water ? 2 : 0) + (show.hearts ? 1.5 : 0)} />}
      {show.seed && <SeedCall key={`s${show.id}`} delay={show.water || show.hearts ? 1 : 0} />}
    </group>
  )
}

// ---------- regar: a mão que desce do céu ----------
//
// Linha do tempo (giftTiming.ts): a mão desce, inclina o regador, despeja andando um pouco
// pela ilha, desinclina e sobe de volta. A água é física de verdade, em escala de cena:
// cada gota sai do chuveirinho na direção do bico, com velocidade e um leque de espalhamento,
// cai com gravidade e um pouco de resistência do ar, e para no CHÃO da ilha (heightAt), não
// num plano. Ao bater: respinga umas gotinhas pra cima e escurece a terra (mancha molhada que
// cresce com a água e seca devagar depois). Gota que passa da borda da ilha cai no vazio.

const GRAVITY = 7.5
const DRAG = 0.35
const DROPS = 320
const SPLASHES = 180
const WET_SPOTS = 28
/** gotas por segundo com o regador inclinado de vez */
const FLOW = 115
/**
 * Inclinação máxima (rad). O chuveirinho aponta ~40° pra cima com o regador em pé; com ~57°
 * de inclinação ele fica um pouco abaixo da horizontal, que é quando a água sai de verdade.
 */
const TILT = 1

const T_TILT = WATER_ARRIVE_S
const T_POUR = T_TILT + WATER_TILT_S
const T_UNTILT = T_POUR + WATER_POUR_S
const T_RISE = T_UNTILT + 0.45
const WET = new Color(0.6, 0.66, 0.74)
const WHITE = new Color(1, 1, 1)
const ROSE_AXIS = new Vector3(1, 0.85, 0).normalize()
const UP = new Vector3(0, 1, 0)

interface Drop {
  alive: boolean
  p: Vector3
  v: Vector3
  size: number
}
interface Splash {
  alive: boolean
  p: Vector3
  v: Vector3
  age: number
}
interface WetSpot {
  x: number
  z: number
  y: number
  wet: number
}

interface WateringHandProps {
  radius: number
  motion: boolean
  heightAt: IslandShape['heightAt']
  color: string
}

function WateringHand({ radius, motion, heightAt, color }: WateringHandProps) {
  const can = useMemo(() => wateringCanGeometry(), [])
  const glove = useMemo(() => gloveGeometry(color), [color])
  const sleeve = useMemo(() => sleeveGeometry(), [])
  const drop = useMemo(() => dropGeometry(), [])
  const spot = useMemo(() => wetSpotGeometry(), [])
  const material = useMemo(() => createFacetMaterial({ edge: 0.4, rim: 0.3, roughness: 0.45 }), [])
  const water = useMemo(() => createFacetMaterial({ edge: 0, rim: 0.55, roughness: 0.15 }), [])
  // mancha molhada: multiplica a cor do chão (branco = nada; azul acinzentado = terra molhada)
  const wetMaterial = useMemo(
    () =>
      new MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: DstColorFactor,
        blendDst: ZeroFactor,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    [],
  )
  useEffect(
    () => () => {
      for (const g of [can, glove, sleeve, drop, spot]) g.dispose()
      for (const m of [material, water, wetMaterial]) m.dispose()
    },
    [can, glove, sleeve, drop, spot, material, water, wetMaterial],
  )

  const arm = useRef<Group>(null)
  const hand = useRef<Group>(null)
  const canRef = useRef<Group>(null)
  const drops = useRef<InstancedMesh>(null)
  const splashes = useRef<InstancedMesh>(null)
  const wets = useRef<InstancedMesh>(null)
  const age = useRef(0)
  const emitDebt = useRef(0)
  const invalidate = useThree((s) => s.invalidate)
  const camera = useThree((s) => s.camera)

  // a mão fica à esquerda e um pouco atrás de quem olha (não tapa a ilha), virada pro centro,
  // e anda um pedaço do círculo enquanto rega
  const plan = useMemo(() => {
    const start = Math.atan2(camera.position.z, camera.position.x) + 2.15
    // grande o bastante pra mão ler como mão (e não um pontinho no canto da ilha)
    const scale = (0.5 + radius * 0.03) * 1.35
    const ring = radius * 0.68
    // a posição da câmera é lida só no começo: girar a câmera no meio não teleporta a mão
    return { start, sweep: motion ? 0.55 : 0, scale, ring, hover: 1.85 + radius * 0.06 }
  }, [radius, motion, camera])

  const pool = useMemo(() => {
    const random = rng(71)
    return {
      random,
      drops: Array.from({ length: DROPS }, (): Drop => ({ alive: false, p: new Vector3(), v: new Vector3(), size: 1 })),
      splashes: Array.from({ length: SPLASHES }, (): Splash => ({ alive: false, p: new Vector3(), v: new Vector3(), age: 0 })),
      wet: [] as WetSpot[],
      nextDrop: 0,
      nextSplash: 0,
    }
  }, [])
  const tmp = useMemo(
    () => ({
      m: new Matrix4(),
      q: new Quaternion(),
      s: new Vector3(),
      tip: new Vector3(),
      ahead: new Vector3(),
      dir: new Vector3(),
      side: new Vector3(),
      up: new Vector3(),
      n: new Vector3(),
      c: new Color(),
      zero: new Matrix4().makeScale(0, 0, 0),
    }),
    [],
  )

  useLayoutEffect(() => {
    for (const mesh of [drops.current, splashes.current, wets.current]) {
      if (!mesh) continue
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, tmp.zero)
      mesh.instanceMatrix.needsUpdate = true
    }
    const w = wets.current
    if (w) for (let i = 0; i < WET_SPOTS; i++) w.setColorAt(i, WHITE)
  }, [tmp])

  const groundAt = (x: number, z: number) => (x * x + z * z < (radius * 0.97) ** 2 ? heightAt(x, z) : null)

  const splash = (at: Vector3, speed: number) => {
    const n = 2 + Math.floor(pool.random() * 2)
    for (let k = 0; k < n; k++) {
      const s = pool.splashes[pool.nextSplash]
      pool.nextSplash = (pool.nextSplash + 1) % SPLASHES
      const a = pool.random() * TAU
      const out = 0.25 + pool.random() * 0.45
      s.alive = true
      s.age = 0
      s.p.copy(at)
      s.v.set(Math.cos(a) * out, 0.55 + pool.random() * 0.7 * Math.min(1, speed / 3), Math.sin(a) * out)
    }
  }

  const wetAt = (x: number, y: number, z: number) => {
    // junta na mancha mais perto (a água cai num lugar e espalha); senão abre outra
    let best: WetSpot | null = null
    let bestD = 0.2 * 0.2
    for (const w of pool.wet) {
      const d = (w.x - x) ** 2 + (w.z - z) ** 2
      if (d < bestD) {
        best = w
        bestD = d
      }
    }
    if (best) best.wet = Math.min(1, best.wet + 0.05)
    else if (pool.wet.length < WET_SPOTS) pool.wet.push({ x, y, z, wet: 0.12 })
  }

  useFrame((_, delta) => {
    const a = arm.current
    const h = hand.current
    const c = canRef.current
    const dm = drops.current
    const sm = splashes.current
    const wm = wets.current
    if (!a || !h || !c || !dm || !sm || !wm || age.current < 0) return
    const dt = Math.min(delta, 0.05)
    age.current += dt
    const t = age.current
    const anyWet = pool.wet.some((w) => w.wet > 0.01)
    const anyWater = pool.drops.some((d) => d.alive) || pool.splashes.some((s) => s.alive)
    if (t > WATER_TOTAL_S && !anyWet && !anyWater) {
      age.current = -1
      a.visible = false
      return
    }

    // ---- a mão: desce, inclina, despeja andando, desinclina, sobe
    const pour = smooth((t - T_POUR) / WATER_POUR_S)
    const angle = plan.start + plan.sweep * pour
    const x = Math.cos(angle) * plan.ring
    const z = Math.sin(angle) * plan.ring
    const ground = heightAt(clamp(x, -radius, radius) * 0.9, clamp(z, -radius, radius) * 0.9)
    const descend = 1 - easeOut(t / WATER_ARRIVE_S)
    const rise = easeIn((t - T_RISE) / (WATER_LEAVE_S - 0.45))
    const bob = motion ? Math.sin(t * 2.1) * 0.04 : 0
    a.position.set(x, ground + plan.hover + bob + (descend + rise) * 7, z)
    a.rotation.set(0, Math.atan2(z, -x), 0) // o bico (+x da mão) aponta pro centro da ilha
    a.scale.setScalar(plan.scale)
    a.visible = t < WATER_TOTAL_S

    const tiltIn = smooth((t - T_TILT) / WATER_TILT_S)
    const tiltOut = smooth((t - T_UNTILT) / 0.45)
    // derrama um pouco mais no meio e balança de leve (mão de gente, não de robô)
    const wobble = motion ? Math.sin(t * 5.3) * 0.035 + Math.sin(t * 1.7) * 0.03 : 0
    const tilt = (TILT + 0.08 * Math.sin(pour * Math.PI)) * tiltIn * (1 - tiltOut)
    h.rotation.set(0, 0, -tilt + wobble * tiltIn * (1 - tiltOut))

    // ---- água nova saindo do chuveirinho
    const flow = smooth((tilt - TILT * 0.55) / (TILT * 0.35))
    if (flow > 0 && t < T_UNTILT + 0.3) {
      c.updateWorldMatrix(true, false)
      tmp.tip.copy(SPOUT_TIP)
      c.localToWorld(tmp.tip)
      tmp.ahead.copy(SPOUT_TIP).addScaledVector(ROSE_AXIS, 0.2)
      c.localToWorld(tmp.ahead)
      const parent = a.parent
      if (parent) {
        parent.worldToLocal(tmp.tip)
        parent.worldToLocal(tmp.ahead)
      }
      tmp.dir.subVectors(tmp.ahead, tmp.tip).normalize()
      // dois eixos de lado do jato, pro leque do chuveirinho
      tmp.side.crossVectors(tmp.dir, UP).normalize()
      tmp.up.crossVectors(tmp.side, tmp.dir).normalize()
      emitDebt.current += FLOW * flow * dt
      while (emitDebt.current >= 1) {
        emitDebt.current -= 1
        const d = pool.drops[pool.nextDrop]
        pool.nextDrop = (pool.nextDrop + 1) % DROPS
        const r = pool.random
        const fan = 0.42 * Math.sqrt(r())
        const fa = r() * TAU
        const speed = (1.15 + r() * 0.35) * plan.scale * 1.45
        d.alive = true
        d.size = 0.75 + r() * 0.5
        d.p.copy(tmp.tip).addScaledVector(tmp.side, (r() - 0.5) * 0.06 * plan.scale).addScaledVector(tmp.up, (r() - 0.5) * 0.06 * plan.scale)
        d.v
          .copy(tmp.dir)
          .addScaledVector(tmp.side, Math.cos(fa) * fan)
          .addScaledVector(tmp.up, Math.sin(fa) * fan)
          .normalize()
          .multiplyScalar(speed)
        // a gota nasce já um pouco andada no quadro (sem isso saem em "degraus" a cada quadro)
        d.p.addScaledVector(d.v, r() * dt)
      }
    }

    // ---- gotas voando
    const drag = Math.exp(-DRAG * dt)
    pool.drops.forEach((d, i) => {
      if (!d.alive) {
        dm.setMatrixAt(i, tmp.zero)
        return
      }
      d.v.y -= GRAVITY * dt
      d.v.multiplyScalar(drag)
      d.p.addScaledVector(d.v, dt)
      const floor = groundAt(d.p.x, d.p.z)
      if (floor !== null && d.p.y <= floor) {
        d.p.y = floor
        splash(d.p, d.v.length())
        wetAt(d.p.x, floor, d.p.z)
        d.alive = false
        dm.setMatrixAt(i, tmp.zero)
        return
      }
      if (d.p.y < -6) {
        d.alive = false // passou da borda e caiu no vazio
        dm.setMatrixAt(i, tmp.zero)
        return
      }
      // esticada no sentido em que anda: rápido vira risquinho, devagar vira gota
      const speed = d.v.length()
      tmp.n.copy(d.v).divideScalar(Math.max(speed, 1e-4))
      tmp.q.setFromUnitVectors(UP, tmp.n)
      // chuveirinho: gotas soltas, um pouco esticadas pela velocidade (não um cano de água)
      const k = d.size * plan.scale * 1.05
      tmp.s.set(k, k * (1 + speed * 0.22), k)
      dm.setMatrixAt(i, tmp.m.compose(d.p, tmp.q, tmp.s))
    })
    dm.instanceMatrix.needsUpdate = true

    // ---- respingos: sobem um pouquinho e somem
    pool.splashes.forEach((s, i) => {
      if (!s.alive) {
        sm.setMatrixAt(i, tmp.zero)
        return
      }
      s.age += dt
      s.v.y -= GRAVITY * dt
      s.p.addScaledVector(s.v, dt)
      const floor = groundAt(s.p.x, s.p.z)
      if (s.age > 0.45 || (floor !== null && s.age > 0.05 && s.p.y < floor)) {
        s.alive = false
        sm.setMatrixAt(i, tmp.zero)
        return
      }
      const k = plan.scale * 0.8 * (1 - s.age / 0.45)
      tmp.s.set(k, k, k)
      sm.setMatrixAt(i, tmp.m.compose(s.p, tmp.q.identity(), tmp.s))
    })
    sm.instanceMatrix.needsUpdate = true

    // ---- terra molhada: cresce com a água, seca devagar depois da regada
    const drying = t > T_UNTILT + 1.2
    pool.wet.forEach((w, i) => {
      if (drying) w.wet = Math.max(0, w.wet - dt / 6)
      const r = 0.07 + 0.22 * Math.sqrt(w.wet)
      tmp.s.set(r, 1, r)
      tmp.n.set(w.x, w.y + 0.012, w.z)
      wm.setMatrixAt(i, w.wet > 0.005 ? tmp.m.compose(tmp.n, tmp.q.identity(), tmp.s) : tmp.zero)
      wm.setColorAt(i, tmp.c.copy(WHITE).lerp(WET, Math.min(1, w.wet * 1.4)))
    })
    wm.instanceMatrix.needsUpdate = true
    if (wm.instanceColor) wm.instanceColor.needsUpdate = true

    invalidate()
  })

  return (
    <>
      <group ref={arm} name="watering-hand" visible={false}>
        {/* a manga e a nuvem ficam paradas; a mão (com o regador) gira no pulso */}
        <mesh geometry={sleeve} material={material} castShadow />
        <group ref={hand}>
          <mesh geometry={glove} material={material} castShadow />
          <group ref={canRef} position={CAN_OFFSET.toArray()}>
            <mesh geometry={can} material={material} castShadow name="watering-can" />
          </group>
        </group>
      </group>
      <instancedMesh ref={drops} args={[drop, water, DROPS]} frustumCulled={false} name="water-drops" />
      <instancedMesh ref={splashes} args={[drop, water, SPLASHES]} frustumCulled={false} />
      <instancedMesh ref={wets} args={[spot, wetMaterial, WET_SPOTS]} frustumCulled={false} renderOrder={1} />
    </>
  )
}

interface HeartState {
  start: number
  life: number
  base: Vector3
  rise: number
  spin: number
  size: number
  phase: number
}

function HeartCloud({ count, radius, motion, delay }: { count: number; radius: number; motion: boolean; delay: number }) {
  const shown = Math.min(count, MAX_HEARTS)
  const geometry = useMemo(() => heartGeometry(), [])
  const material = useMemo(() => createFacetMaterial({ edge: 0.6, rim: 0.4, roughness: 0.45 }), [])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  // poucos corações: grandes, saindo do meio; muitos: pequenos, espalhados pela ilha toda
  const hearts = useMemo<HeartState[]>(() => {
    const random = rng(count * 7 + 3)
    const many = shown > 12
    const spread = many ? Math.min(4, 0.6 + shown * 0.025) : shown * 0.35
    return Array.from({ length: shown }, () => {
      const r = (many ? radius * 0.8 : radius * 0.35) * Math.sqrt(random())
      const a = random() * TAU
      return {
        start: delay + random() * spread,
        life: 3.4 + random() * 1.8,
        base: new Vector3(Math.cos(a) * r, 0.3 + random() * 0.5, Math.sin(a) * r),
        rise: 0.6 + random() * 0.6,
        spin: (random() - 0.5) * 3,
        size: many ? 0.12 + random() * 0.14 : 0.32 + random() * 0.12,
        phase: random() * TAU,
      }
    })
  }, [count, shown, radius, delay])

  const ref = useRef<InstancedMesh>(null)
  const age = useRef(0)
  const invalidate = useThree((s) => s.invalidate)
  const tmp = useMemo(() => ({ m: new Matrix4(), q: new Quaternion(), e: new Euler(), p: new Vector3(), s: new Vector3() }), [])
  const end = useMemo(() => Math.max(...hearts.map((h) => h.start + h.life)), [hearts])

  // começa tudo escondido (escala 0) até cada coração chegar na sua vez
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    const hidden = new Matrix4().makeScale(0, 0, 0)
    for (let i = 0; i < shown; i++) mesh.setMatrixAt(i, hidden)
    mesh.instanceMatrix.needsUpdate = true
  }, [shown])

  useFrame((_, delta) => {
    const mesh = ref.current
    if (!mesh || age.current < 0) return
    age.current += Math.min(delta, 0.05)
    const t = age.current
    if (t > end) {
      age.current = -1
      mesh.visible = false
      return
    }
    hearts.forEach((h, i) => {
      const k = (t - h.start) / h.life
      if (k <= 0 || k >= 1) {
        tmp.s.setScalar(0)
        mesh.setMatrixAt(i, tmp.m.compose(h.base, tmp.q.identity(), tmp.s))
        return
      }
      // aparece com um pulinho, sobe balançando e some encolhendo
      const pop = Math.min(1, k / 0.12)
      const grow = 1 + 2.2 * (pop - 1) ** 3 + 1.2 * (pop - 1) ** 2
      const fade = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1
      const lived = t - h.start
      tmp.p.set(
        h.base.x + (motion ? Math.sin(lived * 1.6 + h.phase) * 0.12 : 0),
        h.base.y + (motion ? lived * h.rise : k * 0.6),
        h.base.z + (motion ? Math.cos(lived * 1.3 + h.phase) * 0.1 : 0),
      )
      tmp.e.set(0, h.phase + (motion ? lived * h.spin : 0), motion ? Math.sin(lived * 2 + h.phase) * 0.2 : 0)
      tmp.s.setScalar(h.size * grow * fade)
      mesh.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.q.setFromEuler(tmp.e), tmp.s))
    })
    mesh.instanceMatrix.needsUpdate = true
    invalidate()
  })

  return <instancedMesh ref={ref} args={[geometry, material, shown]} frustumCulled={false} castShadow name="heart-cloud" />
}
