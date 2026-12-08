// Qual lembrete de água aparece numa pausa. Função pura: recebe os recados, a chave da ficha e o
// número da pausa (o `completedFocuses` do timerMachine) e devolve o que mostrar.
// - Recado de amigo vem primeiro. Com mais de um, revezam: uma pausa de cada amigo.
// - Sem recado, vale a chave da ficha (texto padrão).
// - Nem um nem outro: nada.
import type { WaterNote } from '../../lib/api'

export const OWN_REMINDER_TEXT = 'Hora de beber um copo d’água.'

export interface WaterReminder {
  /** quem mandou o recado (null = a própria pessoa ligou na ficha) */
  from: { id: string; username: string | null } | null
  text: string
}

export function pickReminder(notes: readonly WaterNote[], ownOn: boolean, breakNumber: number): WaterReminder | null {
  if (notes.length > 0) {
    // a 1ª pausa (breakNumber 1) mostra o 1º recado, a 2ª o 2º, e assim por diante
    const note = notes[(((breakNumber - 1) % notes.length) + notes.length) % notes.length]
    return { from: { id: note.from_id, username: note.from_username }, text: note.note }
  }
  return ownOn ? { from: null, text: OWN_REMINDER_TEXT } : null
}

/** "@edu" (ou "Um amigo", se ele ainda não tem nome de usuário). */
export function senderName(from: NonNullable<WaterReminder['from']>): string {
  return from.username ? `@${from.username}` : 'Um amigo'
}

/** Uma linha pra notificação do sistema: "@edu: vai beber água" ou o texto padrão. */
export function reminderLine(reminder: WaterReminder): string {
  return reminder.from ? `${senderName(reminder.from)}: ${reminder.text}` : reminder.text
}
