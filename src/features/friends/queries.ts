// Amigos, ranking e presentes com o TanStack Query. Tudo passa por funções do servidor,
// que conferem a amizade; aqui só se busca, guarda em cache e invalida depois de mudar algo.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  clapEvent,
  friendFeed,
  friendGardenCare,
  friendGardens,
  friendsFocusing,
  friendPlants,
  friendRanking,
  gardenFlowers,
  heartsBetween,
  joinByInvite,
  lastFlowerFor,
  lastGiftTo,
  listFriends,
  nudgeReplies,
  plantFlower,
  removeFriend,
  respondFriendRequest,
  sendFriendRequest,
  sendGift,
  unseenGifts,
  waterGarden,
  type GiftKind,
} from '../../lib/api'

export const friendKeys = {
  all: ['friends'] as const,
  list: ['friends', 'list'] as const,
  ranking: ['friends', 'ranking'] as const,
  gardens: (userId: string) => ['friends', 'gardens', userId] as const,
  plants: (userId: string) => ['friends', 'plants', userId] as const,
  lastGift: (userId: string, kind: GiftKind) => ['friends', 'last-gift', userId, kind] as const,
  lastFlower: (userId: string) => ['friends', 'last-flower', userId] as const,
  flowers: (gardenId: string) => ['flowers', gardenId] as const,
  feed: ['friends', 'feed'] as const,
  unseenGifts: ['gifts', 'unseen'] as const,
  nudgeReplies: ['gifts', 'nudge-replies'] as const,
  care: (userId: string) => ['friends', 'care', userId] as const,
  hearts: (userId: string) => ['friends', 'hearts', userId] as const,
  focusing: ['friends', 'focusing'] as const,
}

export function useFriends() {
  return useQuery({ queryKey: friendKeys.list, queryFn: listFriends })
}

export function useRanking() {
  return useQuery({ queryKey: friendKeys.ranking, queryFn: friendRanking })
}

export function useFriendGardens(userId: string) {
  return useQuery({ queryKey: friendKeys.gardens(userId), queryFn: () => friendGardens(userId), retry: false })
}

export function useFriendPlants(userId: string) {
  return useQuery({ queryKey: friendKeys.plants(userId), queryFn: () => friendPlants(userId), retry: false })
}

export function useLastGift(userId: string, kind: GiftKind) {
  return useQuery({ queryKey: friendKeys.lastGift(userId, kind), queryFn: () => lastGiftTo(userId, kind) })
}

/** Última flor que eu plantei pra esse amigo (o limite é 1 por semana, somando os jardins dele). */
export function useLastFlower(userId: string, gardenIds: string[]) {
  return useQuery({ queryKey: [...friendKeys.lastFlower(userId), gardenIds.join()], queryFn: () => lastFlowerFor(gardenIds), enabled: gardenIds.length > 0 })
}

/** Flores de um jardim (meu ou de amigo). Sem jardim, não busca. */
export function useGardenFlowers(gardenId: string | null) {
  return useQuery({ queryKey: friendKeys.flowers(gardenId ?? ''), queryFn: () => gardenFlowers(gardenId!), enabled: !!gardenId })
}

export function useFeed() {
  return useQuery({ queryKey: friendKeys.feed, queryFn: friendFeed })
}

/** Chamados que o amigo atendeu (mesma ideia dos presentes: parados na tela, buscados de novo na próxima visita). */
export function useNudgeReplies() {
  return useQuery({ queryKey: friendKeys.nudgeReplies, queryFn: nudgeReplies, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false })
}

export function useClap() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ to, eventKey }: { to: string; eventKey: string }) => clapEvent(to, eventKey),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: friendKeys.feed }),
  })
}

export function usePlantFlower(friendId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ gardenId, color, note }: { gardenId: string; color: string; note?: string }) => plantFlower(gardenId, color, note),
    onSuccess: (flower) => {
      void queryClient.invalidateQueries({ queryKey: friendKeys.flowers(flower.garden_id) })
      void queryClient.invalidateQueries({ queryKey: friendKeys.lastFlower(friendId) })
    },
  })
}

/**
 * Presentes não vistos. A lista fica parada enquanto a tela está aberta (mesmo depois de
 * marcar como vistos, a animação continua com o que chegou) e é jogada fora ao sair:
 * na próxima visita, busca de novo.
 */
export function useUnseenGifts() {
  return useQuery({ queryKey: friendKeys.unseenGifts, queryFn: unseenGifts, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false })
}

/** Mutações de amizade: depois de qualquer uma, lista e ranking são buscados de novo. */
function useFriendMutation<T, R>(fn: (arg: T) => Promise<R>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: friendKeys.all }),
  })
}

export const useSendFriendRequest = () => useFriendMutation(sendFriendRequest)
export const useRespondFriendRequest = () =>
  useFriendMutation(({ userId, accept }: { userId: string; accept: boolean }) => respondFriendRequest(userId, accept))
export const useRemoveFriend = () => useFriendMutation(removeFriend)
export const useJoinByInvite = () => useFriendMutation(joinByInvite)

export function useSendGift(to: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ kind, amount }: { kind: GiftKind; amount?: number }) => sendGift(to, kind, amount),
    onSuccess: (_, { kind }) => queryClient.invalidateQueries({ queryKey: friendKeys.lastGift(to, kind) }),
  })
}

/** Quando cada jardim do amigo teve foco e foi regado (a ilha dele amarela igual à dele). */
export function useFriendGardenCare(userId: string) {
  return useQuery({ queryKey: friendKeys.care(userId), queryFn: () => friendGardenCare(userId), retry: false })
}

/**
 * Corações trocados desde sempre. Buscado uma vez por visita: os desta visita o HeartTap soma
 * por cima (buscar de novo no meio contaria duas vezes os que acabaram de ir).
 */
export function useHeartsBetween(userId: string) {
  return useQuery({ queryKey: friendKeys.hearts(userId), queryFn: () => heartsBetween(userId), staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false })
}

/** Amigos focando agora. Confere de minuto em minuto enquanto a tela está aberta. */
export function useFriendsFocusing(enabled = true) {
  return useQuery({ queryKey: friendKeys.focusing, queryFn: friendsFocusing, enabled, refetchInterval: 60_000, staleTime: 30_000 })
}

/** Regar um jardim do amigo: devolve a planta seca que rebrotou (ou null). */
export function useWaterGarden(friendId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (gardenId: string) => waterGarden(gardenId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: friendKeys.lastGift(friendId, 'water') }),
  })
}
