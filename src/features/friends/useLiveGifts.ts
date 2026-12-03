// Presentes chegando ao vivo, pelo Realtime do Supabase: um canal que escuta os inserts em
// `gifts` com `to_id` = você. A RLS de gifts também vale aqui: o servidor só entrega a linha
// pra quem pode lê-la. Os corações chegam em lotes (o HeartTap junta e manda a cada ~0,7 s),
// então aqui se espera um instante sem novidade (ou no máximo 2,5 s) e avisa uma vez só.
//
// Sem Realtime (backend local, rede caindo) nada quebra: o canal só não entrega nada, e os
// presentes aparecem como antes, na próxima vez que a tela abre.
import { useEffect, useRef } from 'react'
import { supabase } from '../../lib/supabase'
import type { Tables } from '../../lib/database.types'

export type GiftRow = Tables<'gifts'>

const QUIET_MS = 900
const MAX_WAIT_MS = 2500

export function useLiveGifts(userId: string | null | undefined, onBatch: (gifts: GiftRow[]) => void) {
  // a função mais nova, sem refazer a inscrição a cada render
  const latest = useRef(onBatch)
  useEffect(() => {
    latest.current = onBatch
  })

  useEffect(() => {
    if (!userId) return
    let batch: GiftRow[] = []
    let quiet: number | null = null
    let firstAt = 0

    const deliver = () => {
      if (quiet !== null) window.clearTimeout(quiet)
      quiet = null
      const gifts = batch
      batch = []
      if (gifts.length) latest.current(gifts)
    }

    const channel = supabase
      .channel(`presentes:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'gifts', filter: `to_id=eq.${userId}` }, (payload) => {
        if (batch.length === 0) firstAt = performance.now()
        batch.push(payload.new as GiftRow)
        if (quiet !== null) window.clearTimeout(quiet)
        // lote parado por um instante, ou esperando demais: entrega
        quiet = window.setTimeout(deliver, performance.now() - firstAt > MAX_WAIT_MS ? 0 : QUIET_MS)
      })
      .subscribe()

    return () => {
      if (quiet !== null) window.clearTimeout(quiet)
      void supabase.removeChannel(channel)
    }
  }, [userId])
}
