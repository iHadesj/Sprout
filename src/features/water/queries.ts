// Lembrete de água com o TanStack Query: os recados que eu recebi, o que eu deixei pra um
// amigo e as mudanças (deixar, trocar, tirar, apagar). Quem confere amizade e tamanho é o banco.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { dismissWaterNote, myWaterNotes, setWaterNote, waterNoteTo } from '../../lib/api'
import { useProfile } from '../account/queries'
import { pickReminder } from './reminder'

export const waterKeys = {
  mine: ['water', 'mine'] as const,
  to: (userId: string) => ['water', 'to', userId] as const,
}

/** Recados de água que eu recebi. Sem a migration no banco ainda, fica vazio (não quebra a pausa). */
export function useWaterNotes() {
  return useQuery({ queryKey: waterKeys.mine, queryFn: myWaterNotes, retry: false, staleTime: 5 * 60_000 })
}

/** O lembrete desta pausa (null = nenhum). `breakNumber` é o completedFocuses do timer. */
export function useWaterReminder(breakNumber: number) {
  const notes = useWaterNotes()
  const profile = useProfile()
  return pickReminder(notes.data ?? [], profile.data?.water_reminder === true, breakNumber)
}

/** O recado que eu deixei pra esse amigo. */
export function useWaterNoteTo(userId: string) {
  return useQuery({ queryKey: waterKeys.to(userId), queryFn: () => waterNoteTo(userId), retry: false })
}

/** Deixar, trocar ou (em branco) tirar o recado pra um amigo. */
export function useSetWaterNote(userId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (note: string) => setWaterNote(userId, note),
    onSuccess: (_, note) => queryClient.setQueryData(waterKeys.to(userId), note.trim() || null),
  })
}

/** Apagar um recado que eu recebi. */
export function useDismissWaterNote() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (from: string) => dismissWaterNote(from),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: waterKeys.mine }),
  })
}
