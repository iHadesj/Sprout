// Bilhete de presentes recebidos (regar, corações, flores, aplausos, chamados) e dos seus
// chamados que alguém atendeu. A animação toca na ilha; aqui fica quem mandou e o "ver de novo".
import { motion } from 'motion/react'
import { HeartIcon } from '../../components/icons/heart'
import { spring } from '../../lib/motion'
import { sentence } from './sentence'
import type { Line } from './useReceivedGifts'
import styles from './ReceivedGifts.module.css'

interface GiftNoteProps {
  lines: Line[]
  answered: { who: string; minutes: number }[]
  onReplay: () => void
}

export function GiftNote({ lines, answered, onReplay }: GiftNoteProps) {
  return (
    <motion.aside
      className={styles.note}
      aria-label="Presentes recebidos"
      initial={{ opacity: 0, y: -16, rotate: -5 }}
      animate={{ opacity: 1, y: 0, rotate: -1.5 }}
      transition={{ ...spring.pop, delay: 0.3 }}
    >
      <span className={styles.icon} aria-hidden="true">
        <HeartIcon size={16} filled />
      </span>
      <ul className={styles.lines}>
        {lines.map((line) => (
          <li key={line.from}>{sentence(line)}</li>
        ))}
        {answered.map((a) => (
          <li key={`r${a.who}`}>
            {a.who} atendeu seu chamado e focou <span className="mono">{a.minutes} min</span>
          </li>
        ))}
      </ul>
      {lines.length > 0 && (
        <button type="button" className={styles.replay} onClick={onReplay}>
          ver de novo
        </button>
      )}
    </motion.aside>
  )
}
