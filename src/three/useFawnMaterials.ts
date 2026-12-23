// Materiais do cervinho da surpresa (ver Fawn.tsx): pelo, olhos e o nariz aceso do natal. Todos
// respeitam o mesmo plano de corte, que é o que faz ele sumir atrás da árvore.
import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { DoubleSide, Plane, Vector3 } from 'three'
import { createFacetMaterial } from './facetMaterial'

export function useFawnMaterials() {
  const made = useMemo(() => {
    // começa longe: nada é cortado até a fuga
    const plane = new Plane(new Vector3(0, 1, 0), 1e4)
    const coat = createFacetMaterial({ side: DoubleSide, edge: 0.1, rim: 0.26, roughness: 0.82 })
    const eye = createFacetMaterial({ side: DoubleSide, edge: 0, rim: 0.3, roughness: 0.16 })
    const nose = createFacetMaterial({ side: DoubleSide, edge: 0, rim: 0.5, roughness: 0.18 })
    nose.userData.uniforms.uGlow.value = 1.5
    for (const m of [coat, eye, nose]) {
      m.clippingPlanes = [plane]
      m.clipShadows = true
    }
    return { plane, coat, eye, nose }
  }, [])
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    // por padrão o three ignora planos de corte que são de um material só
    const before = gl.localClippingEnabled
    gl.localClippingEnabled = true
    return () => {
      gl.localClippingEnabled = before
      made.coat.dispose()
      made.eye.dispose()
      made.nose.dispose()
    }
  }, [gl, made])
  return made
}
