// O lembrete de água na ficha da pausa: um recado na margem do caderno ("recado de @edu" e a
// frase dele) com o botão "Bebi". Entra junto com a ficha da pausa (nada aparece sozinho).
// "Bebi" rega a ilha (só a animação, ver waterShow.ts) e, se o recado é de um amigo, avisa ele.
import { useState } from 'react'
import { motion } from 'motion/react'
import { Button } from '../../components/Button'
import { DropletIcon } from '../../components/icons/droplet'
import { drankWater } from '../../lib/api'
import { fadeUp } from '../../lib/motion'
import { senderName, type WaterReminder as Reminder } from './reminder'
import { useWaterShow } from './waterShow'
import styles from './WaterReminder.module.css'

interface WaterReminderProps {
  reminder: Reminder
  gardenId: string
}

export function WaterReminder({ reminder, gardenId }: WaterReminderProps) {
  const play = useWaterShow((s) => s.play)
  // null = ainda não bebeu; depois, o que dizer embaixo
  const [after, setAfter] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const from = reminder.from

  async function drink() {
    play(gardenId)
    if (!from) {
      setAfter('Boa.')
      return
    }
    setBusy(true)
    // se não chegar, não tem o que fazer: a água já foi bebida
    const told = await drankWater(from.id).catch(() => false)
    setBusy(false)
    setAfter(told ? `${senderName(from)} vai ver que você bebeu.` : 'Boa.')
  }

  return (
    <motion.aside className={styles.note} aria-label="Lembrete de água" variants={fadeUp} initial="hidden" animate="show">
      {from && <p className={styles.from}>recado de {senderName(from)}</p>}
      <p className={styles.text}>{from ? `“${reminder.text}”` : reminder.text}</p>
      {after ? (
        <p className={styles.after} role="status">
          {after}
        </p>
      ) : (
        <Button variant="secondary" size="sm" busy={busy} icon={<DropletIcon size={15} />} onClick={() => void drink()}>
          Bebi
        </Button>
      )}
    </motion.aside>
  )
}
