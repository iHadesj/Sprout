// A frase de um presente recebido ("@nanda regou Faculdade e mandou 40 corações", "@nanda bebeu
// água"), usada no bilhete da página principal e no aviso de quando o presente chega ao vivo.
import type { Line } from './useReceivedGifts'

/** "a, b e c" */
export function joinAll(parts: string[]) {
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`
}

export function sentence({ from, water, watered, hearts, flowers, claps, seed, drank }: Line) {
  const parts: string[] = []
  if (water) parts.push(watered.length ? `regou ${joinAll([...new Set(watered)])}` : 'regou seu jardim')
  if (hearts > 0) parts.push(`mandou ${hearts} ${hearts === 1 ? 'coração' : 'corações'}`)
  if (flowers.length) parts.push(`plantou ${flowers.length === 1 ? 'uma flor' : `${flowers.length} flores`} em ${joinAll([...new Set(flowers)])}`)
  if (claps.length) parts.push(claps.length === 1 ? `aplaudiu ${claps[0]}` : `aplaudiu ${claps.length} conquistas suas`)
  if (seed) parts.push('te chamou pra focar')
  if (drank > 0) parts.push(drank === 1 ? 'bebeu água' : `bebeu água ${drank} vezes`)
  return `${from} ${joinAll(parts)}`
}
