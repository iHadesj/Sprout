// Névoa embaixo da ilha: ela flutua alto, no céu, e as raízes somem num véu macio em vez de
// terminarem no nada. São poucos flocos translúcidos (sprites, sempre de frente pra câmera)
// numa faixa logo abaixo da terra, onde ela já se mistura com o papel.
//
// Fica fora do <Float> da ilha de propósito: a ilha balança e a névoa não, e é essa diferença
// que dá a sensação de altura. Os flocos derivam devagar só com a cena "viva"; na tela de foco
// (nada se mexe sozinho) e com "reduzir movimento" ficam parados.
//
// A cor não pode ser a do papel (o canvas é transparente sobre ele, a névoa sumiria): os flocos
// são mais claros em cima e branco-azulados embaixo, como nuvem vista de cima.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CanvasTexture, Color, SRGBColorSpace, Sprite, SpriteMaterial } from 'three'
import { rng } from './random'

/** Cores do floco: o alto pega o sol, a barriga fica na sombra fria (sRGB). */
const MIST_TOP = '#ffffff'
const MIST_BELLY = '#e3e8ee'
/** De noite e com chuva o véu escurece um pouco pro cinza-azulado. */
const MIST_DUSK = new Color('#b9c2cf')

/**
 * Quantos flocos. Poucos de propósito: cada um é um quadro translúcido grande, e o custo é a área
 * pintada (num celular fraco ou sem GPU, 10 flocos tiravam 20% dos quadros por segundo).
 */
const PUFFS = 6

let texture: CanvasTexture | null = null

/** Um floco: tufos redondos sobrepostos (borda irregular) com o degradê de cima pra baixo. */
function mistTexture(): CanvasTexture {
  if (texture) return texture
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const random = rng(7)
  // tufos: o do meio é o maior, os outros espalham em volta (mais pros lados que pra cima).
  // Todos terminam antes da borda do quadro (deslocamento + raio < metade): tufo cortado pela
  // borda viraria uma quina reta na névoa. E enchem o quadro: floco menor, menos pixel pintado.
  for (let i = 0; i < 9; i++) {
    const a = random() * Math.PI * 2
    const d = i === 0 ? 0 : (0.08 + random() * 0.1) * size
    const x = size / 2 + Math.cos(a) * d * 1.4
    const y = size / 2 + Math.sin(a) * d * 0.7
    const r = (i === 0 ? 0.42 : 0.17 + random() * 0.08) * size
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, 'rgba(255,255,255,0.55)')
    g.addColorStop(0.55, 'rgba(255,255,255,0.28)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }
  // pinta por cima só onde já tem floco (o alfa fica como está)
  ctx.globalCompositeOperation = 'source-atop'
  const shade = ctx.createLinearGradient(0, size * 0.2, 0, size * 0.85)
  shade.addColorStop(0, MIST_TOP)
  shade.addColorStop(1, MIST_BELLY)
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, size, size)
  texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

interface Puff {
  x: number
  y: number
  z: number
  scale: number
  opacity: number
  /** deriva: amplitude, velocidade e fase próprias */
  drift: number
  speed: number
  phase: number
}

/**
 * Flocos numa coroa embaixo da ilha (um pouco mais larga que ela), em duas alturas. A de cima
 * começa abaixo da beirada mesmo contando a metade de cima do floco: névoa embaixo, nunca em cima.
 */
function planPuffs(radius: number, depth: number, seed: number): Puff[] {
  const random = rng(seed ^ 0x6d157)
  const count = PUFFS
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2 + random() * 0.5
    const ring = radius * (0.35 + random() * 0.75)
    const low = i % 3 === 0
    return {
      x: Math.cos(a) * ring,
      y: -(low ? 2.3 + random() * 0.45 : 1.6 + random() * 0.35) * depth,
      z: Math.sin(a) * ring,
      scale: radius * (low ? 1.05 + random() * 0.35 : 0.75 + random() * 0.35),
      opacity: low ? 0.55 + random() * 0.15 : 0.75 + random() * 0.2,
      drift: 0.15 + random() * 0.25,
      speed: 0.04 + random() * 0.05,
      phase: random() * Math.PI * 2,
    }
  })
}

interface MistProps {
  radius: number
  depth: number
  seed: number
  /** a névoa deriva (cena viva, fora do foco) */
  drifting: boolean
  /** 0 = dia, 1 = noite fechada */
  night: number
  raining: boolean
  /** fração do chão que a cena aguenta agora (PerformanceMonitor): a névoa rareia junto */
  share?: number
}

export function Mist({ radius, depth, seed, drifting, night, raining, share = 1 }: MistProps) {
  const puffs = useMemo(() => planPuffs(radius, depth, seed), [radius, depth, seed])
  // um material por floco: cada um tem a própria opacidade (são poucos)
  const materials = useMemo(
    () => puffs.map((p) => new SpriteMaterial({ map: mistTexture(), transparent: true, opacity: p.opacity, depthWrite: false, toneMapped: false })),
    [puffs],
  )
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials])
  // tom do véu: branco de dia; mais cinza-azulado de noite e com chuva
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const dusk = Math.min(1, night * 0.7 + (raining ? 0.45 : 0))
    for (const m of materials) m.color.set(MIST_TOP).lerp(MIST_DUSK, dusk)
    invalidate()
  }, [materials, night, raining, invalidate])

  const sprites = useRef<(Sprite | null)[]>([])
  useFrame(({ clock }) => {
    if (!drifting) return
    const t = clock.elapsedTime
    puffs.forEach((p, i) => {
      const s = sprites.current[i]
      if (!s) return
      // deriva lenta, como nuvem passando: anda e volta, sem nunca sair de baixo da ilha
      s.position.x = p.x + Math.sin(t * p.speed + p.phase) * p.drift * radius * 0.3
      s.position.z = p.z + Math.cos(t * p.speed * 0.8 + p.phase) * p.drift * radius * 0.2
    })
  })

  return (
    <group name="mist">
      {puffs.map((p, i) => (
        <sprite
          // aparelho apertado (o chão rareando): a névoa rareia junto, até 3 flocos
          visible={i < Math.max(3, Math.round(PUFFS * share))}
          key={i}
          ref={(s) => void (sprites.current[i] = s)}
          material={materials[i]}
          position={[p.x, p.y, p.z]}
          scale={[p.scale * 1.7, p.scale * 0.6, 1]}
        />
      ))}
    </group>
  )
}
