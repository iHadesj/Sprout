// A mão passando pela ilha: segue o mouse sobre o chão e as árvores e repassa pro shader do
// vento (facetMaterial: uPointer, uTouch, uStir). O capim se abre em volta do mouse e a copa
// perto dele chacoalha conforme ele anda.
//
// Nada de estado do React: o ponto e o agito ficam numa ref e vão pros uniforms no useFrame.
// Só com mouse (no toque, arrastar é girar a câmera) e só com a cena viva: na tela de foco e com
// "reduzir movimento", desligado.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { Vector3 } from 'three'
import type { FacetMaterial } from './facetMaterial'

export interface TouchHandlers {
  onPointerMove: (event: ThreeEvent<PointerEvent>) => void
  onPointerOut: (event: ThreeEvent<PointerEvent>) => void
}

export function useHandTouch(materials: FacetMaterial[], enabled: boolean): TouchHandlers {
  const state = useRef({
    point: new Vector3(),
    has: false,
    /** objetos em que o mouse está agora (chão, árvores): um só já conta como "em cima" */
    over: new Set<string>(),
    touch: 0,
    stir: 0,
  })
  const on = useRef(enabled)
  useLayoutEffect(() => {
    on.current = enabled
  })
  useEffect(() => {
    // em desenvolvimento: dá pra ler o toque nos testes E2E
    if (!import.meta.env.DEV) return
    const s = state.current
    window.__sproutTouch = s
    return () => {
      if (window.__sproutTouch === s) window.__sproutTouch = undefined
    }
  }, [])

  useFrame((_, delta) => {
    const s = state.current
    if (!on.current) s.over.clear()
    const target = s.over.size > 0 ? 1 : 0
    // entra e sai em ~150 ms; o agito acalma em ~1 s depois que o mouse para
    s.touch += (target - s.touch) * (1 - Math.exp(-delta * 7))
    s.stir *= Math.exp(-delta * 2.2)
    if (s.touch < 1e-3 && s.stir < 1e-3 && materials[0]?.userData.uniforms.uTouch.value === 0) return
    const touch = s.touch < 1e-3 ? 0 : s.touch
    const stir = s.stir < 1e-3 ? 0 : s.stir
    for (const m of materials) {
      const u = m.userData.uniforms
      u.uPointer.value.copy(s.point)
      u.uTouch.value = touch
      u.uStir.value = stir
    }
  })

  return useMemo<TouchHandlers>(
    () => ({
      onPointerMove(event) {
        if (!on.current || event.pointerType !== 'mouse') return
        // o mais perto da câmera vale (a copa na frente do chão); o resto não recebe o ponto
        event.stopPropagation()
        const s = state.current
        // o agito cresce com o quanto o mouse andou na ilha (em unidades do mundo)
        if (s.has) s.stir = Math.min(1, s.stir + s.point.distanceTo(event.point) * 0.9)
        s.point.copy(event.point)
        s.has = true
        s.over.add(event.object.uuid)
      },
      onPointerOut(event) {
        state.current.over.delete(event.object.uuid)
      },
    }),
    [],
  )
}
