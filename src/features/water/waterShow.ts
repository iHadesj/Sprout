// A regada do "Bebi" na ilha da própria pessoa: a mesma mão com regador que um amigo manda, só
// a animação. Não chama o water_garden (não rebrota seca nem mexe no amarelado): beber água é
// cuidado com você, não com a planta, e desistir do foco tem que continuar pesando.
// Fica num store pequeno porque o botão mora na ficha da pausa e a cena, no GardenLayout.
import { create } from 'zustand'
import type { GiftShow } from '../../three/GiftEffects'
import { WATER_TOTAL_S } from '../../three/giftTiming'

/** A regada acaba e a terra molhada seca (~6 s); depois disso a cena não precisa mais dela. */
const CLEAR_AFTER_MS = (WATER_TOTAL_S + 9) * 1000

interface WaterShowStore {
  /** jardim onde a regada está tocando (outro jardim aberto depois não repete a animação) */
  gardenId: string | null
  show: GiftShow | null
  play: (gardenId: string) => void
}

let clearTimer: number | undefined

export const useWaterShow = create<WaterShowStore>()((set, get) => ({
  gardenId: null,
  show: null,
  play: (gardenId) => {
    window.clearTimeout(clearTimer)
    set({ gardenId, show: { id: (get().show?.id ?? 0) + 1, water: true, hearts: 0 } })
    clearTimer = window.setTimeout(() => set({ gardenId: null, show: null }), CLEAR_AFTER_MS)
  },
}))
