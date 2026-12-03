// O palco do jardim: a cena 3D (carregada sob demanda) e, enquanto ela carrega, se o
// navegador não tiver WebGL ou se a cena quebrar, a ilhazinha em SVG. O resumo em texto fica
// escondido na tela mas disponível pra leitor de tela, já que a cena 3D não tem como ser lida.
import { lazy, Suspense } from 'react'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import type { Garden, GardenFlower, Plant } from '../../lib/api'
import { useFocusStore } from '../../stores/focusStore'
import type { GiftShow } from '../../three/GiftEffects'
import { isOurs } from '../surprise/surprise'
import type { HonestySeal } from '../stats/insights'
import { biomeOf } from './gardenOptions'
import { IslandIcon } from './IslandIcon'
import { describeGrowing, summarizePlants } from './plants'
import styles from './GardenLayout.module.css'

const GardenScene = lazy(() => import('../../three/GardenScene'))

interface GardenStageProps {
  garden: Garden
  plants: Plant[]
  neglected: boolean
  /** uma planta morreu hoje aqui: chove na ilha */
  raining?: boolean
  seal: HonestySeal | null
  /** no índice: cena menor, sem zoom pela roda do mouse */
  compact?: boolean
  gifts?: GiftShow | null
  /** jardim de um amigo */
  visiting?: boolean
  /** flores que amigos plantaram */
  flowers?: GardenFlower[]
  /** corações saindo ao vivo (visita) */
  liveHearts?: number
  /** a câmera entrou (true) ou saiu (false) do close-up do cervinho */
  onCloseUpChange?: (on: boolean) => void
}

export function GardenStage({ garden, plants, neglected, raining = false, seal, compact = false, gifts = null, flowers, liveHearts, onCloseUpChange }: GardenStageProps) {
  // a árvore velha da surpresa: só nos jardins das duas contas (pelo id do dono do jardim)
  const oldTree = isOurs(garden.user_id)
  const focusMode = useFocusStore((s) => s.timer.phase === 'focus' || s.timer.phase === 'review')
  const { growing, grown, dead } = summarizePlants(plants)
  const placeholder = (
    <div className={styles.placeholder}>
      <IslandIcon color={garden.color} biome={biomeOf(garden.biome)} empty={!growing} />
    </div>
  )

  return (
    <div className={styles.sceneBox} data-growing-growth={growing?.growth ?? ''}>
      <ErrorBoundary fallback={placeholder}>
        <Suspense fallback={placeholder}>
          <GardenScene
            garden={garden}
            plants={plants}
            focusMode={focusMode}
            neglected={neglected}
            raining={raining}
            sealLevel={seal?.level ?? 0}
            fallback={placeholder}
            compact={compact}
            gifts={gifts}
            flowers={flowers}
            liveHearts={liveHearts}
            oldTree={oldTree}
            onCloseUpChange={onCloseUpChange}
          />
        </Suspense>
      </ErrorBoundary>
      <p className="visually-hidden" data-testid="garden-summary">
        {growing ? `Crescendo: ${describeGrowing(growing, garden.biome)}` : 'Nenhuma planta crescendo'}. {grown} adultas, {dead} secas.
        {neglected && ' Folhas amareladas: faz mais de 3 dias sem foco aqui.'}
        {raining && ' Está chovendo: uma árvore morreu hoje aqui.'}
        {seal && ` ${seal.label}.`}
      </p>
    </div>
  )
}
