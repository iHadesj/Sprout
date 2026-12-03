// A ilha: a geometria (e a altura do chão) é calculada no GardenScene, aqui só é desenhada.
import { useEffect } from 'react'
import type { FacetMaterial } from './facetMaterial'
import type { IslandShape } from './islandGeometry'
import type { TouchHandlers } from './useHandTouch'

/** `touch`: o chão segue o mouse (o capim se abre em volta dele). */
export function Island({ shape, material, touch }: { shape: IslandShape; material: FacetMaterial; touch?: TouchHandlers }) {
  useEffect(() => () => shape.geometry.dispose(), [shape])
  return <mesh geometry={shape.geometry} material={material} receiveShadow castShadow name="island" {...touch} />
}
