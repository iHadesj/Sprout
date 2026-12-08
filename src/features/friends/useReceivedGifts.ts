// Presentes recebidos, prontos pra tela: agrupados por amigo, com a animação pra ilha, mais os
// chamados seus que alguém atendeu. Ao chegarem, o servidor marca como vistos; "ver de novo"
// só repete a animação.
// Com a tela aberta, os novos chegam ao vivo (useLiveGifts): tocam na ilha na hora, só eles,
// e entram no bilhete junto com os que já estavam lá. Regada que chega espera a água tocar o
// chão e então busca de novo jardins e plantas: o verde volta e a seca rebrota na frente da pessoa.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { markGiftsSeen, markNudgeRepliesSeen, unseenGifts, type UnseenGift } from '../../lib/api'
import { toast } from '../../lib/toast'
import type { GiftShow } from '../../three/GiftEffects'
import { WATER_LANDS_MS } from '../../three/giftTiming'
import { useAuth } from '../auth/authContext'
import { gardenKeys } from '../gardens/queries'
import { useNudgeReplies, useUnseenGifts } from './queries'
import { sentence } from './sentence'
import { useLiveGifts } from './useLiveGifts'

export interface Line {
  from: string
  water: boolean
  /** jardins regados (regadas antigas não diziam qual: aí fica vazio) */
  watered: string[]
  hearts: number
  /** jardins onde plantou flor */
  flowers: string[]
  /** conquistas aplaudidas ("sua macieira adulta") */
  claps: string[]
  seed: boolean
  /** vezes que bebeu água pelo seu recado ("Bebi" na pausa dele) */
  drank: number
}

/** Junta os presentes por quem mandou. */
function byFriend(gifts: UnseenGift[]): Line[] {
  const map = new Map<string, Line>()
  for (const g of gifts) {
    const line = map.get(g.from_id) ?? {
      from: g.from_username ? `@${g.from_username}` : 'Um amigo',
      water: false,
      watered: [],
      hearts: 0,
      flowers: [],
      claps: [],
      seed: false,
      drank: 0,
    }
    if (g.kind === 'water') {
      line.water = true
      line.watered.push(...g.notes)
    }
    else if (g.kind === 'heart') line.hearts += g.amount
    else if (g.kind === 'flower') line.flowers.push(...g.notes)
    else if (g.kind === 'clap') line.claps.push(...g.notes)
    else if (g.kind === 'seed') line.seed = true
    else if (g.kind === 'drink') line.drank += g.amount
    map.set(g.from_id, line)
  }
  return [...map.values()]
}

/** A animação de um conjunto de linhas (null = nada pra tocar). */
function showOf(lines: Line[], id: number): GiftShow | null {
  if (!lines.length) return null
  return {
    id,
    water: lines.some((l) => l.water),
    hearts: lines.reduce((sum, l) => sum + l.hearts, 0),
    claps: lines.reduce((sum, l) => sum + l.claps.length, 0),
    seed: lines.some((l) => l.seed),
  }
}

export function useReceivedGifts() {
  const unseen = useUnseenGifts()
  const replies = useNudgeReplies()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const marked = useRef({ gifts: false, replies: false })
  // os que chegaram ao vivo com a tela aberta
  const [live, setLive] = useState<UnseenGift[]>([])
  // id da animação: um contador só, pra "ver de novo" e as ao vivo nunca repetirem número
  const counter = useRef(1)
  const [playing, setPlaying] = useState<{ id: number; only: Line[] | null }>({ id: 1, only: null })

  useEffect(() => {
    if (marked.current.gifts || !unseen.data?.length) return
    marked.current.gifts = true
    void markGiftsSeen().catch(() => {
      marked.current.gifts = false // tenta de novo na próxima vez
    })
  }, [unseen.data])

  useEffect(() => {
    if (marked.current.replies || !replies.data?.length) return
    marked.current.replies = true
    void markNudgeRepliesSeen().catch(() => {
      marked.current.replies = false
    })
  }, [replies.data])

  const onLive = useCallback(
    async (gifts: { kind: string }[]) => {
      // a linha do Realtime não traz o nome de quem mandou: a lista agrupada vem do servidor
      let fresh: UnseenGift[]
      try {
        fresh = await unseenGifts()
      } catch {
        return // aparece na próxima vez que a tela abrir
      }
      if (!fresh.length) return
      void markGiftsSeen().catch(() => {})
      const lines = byFriend(fresh)
      setLive((list) => [...list, ...fresh])
      counter.current += 1
      setPlaying({ id: counter.current, only: lines })
      lines.forEach((line) => toast.success(sentence(line)))
      if (gifts.some((g) => g.kind === 'water')) {
        window.setTimeout(() => {
          void queryClient.invalidateQueries({ queryKey: ['stats'] })
          // ['plants'] pega as plantas de todos os jardins e as de cada um
          void queryClient.invalidateQueries({ queryKey: [gardenKeys.plants()[0]] })
        }, WATER_LANDS_MS)
      }
    },
    [queryClient],
  )
  useLiveGifts(user?.id, (gifts) => void onLive(gifts))

  const lines = useMemo(() => byFriend([...(unseen.data ?? []), ...live]), [unseen.data, live])
  const answered = useMemo(
    () => (replies.data ?? []).map((r) => ({ who: r.to_username ? `@${r.to_username}` : 'Um amigo', minutes: r.minutes })),
    [replies.data],
  )
  const show = showOf(playing.only ?? lines, playing.id)

  const replay = () => {
    counter.current += 1
    setPlaying({ id: counter.current, only: null })
  }

  return { lines, answered, show, replay }
}
