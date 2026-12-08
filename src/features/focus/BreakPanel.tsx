import { ArrowRightIcon } from '../../components/icons/arrow-right'
import { Button } from '../../components/Button'
import type { RatingResult } from '../../lib/api'
import { formatClock } from '../../lib/format'
import { useWaterReminder } from '../water/queries'
import { WaterReminder } from '../water/WaterReminder'
import { ResultSummary } from './ResultSummary'
import { TimerLabel } from './TimerLabel'
import { remainingMs, type TimerState } from './timerMachine'
import styles from './FocusScreen.module.css'

interface BreakPanelProps {
  timer: TimerState
  gardenId: string
  result: RatingResult | null
  onSkip: () => void
}

export function BreakPanel({ timer, gardenId, result, onSkip }: BreakPanelProps) {
  const long = timer.breakTotalMs > timer.breakMs
  // lembrete de água: amarrado à pausa (cada pausa é um completedFocuses novo), não a um relógio
  const water = useWaterReminder(timer.completedFocuses)

  return (
    <>
      {result && <ResultSummary result={result} />}
      <div className={styles.breakBox}>
        <TimerLabel
          tone="break"
          progress={remainingMs(timer) / timer.breakTotalMs}
          label={formatClock(remainingMs(timer))}
          caption={long ? 'pausa longa' : 'pausa'}
        />
        <Button variant="secondary" icon={<ArrowRightIcon size={16} />} onClick={onSkip}>
          Pular pausa
        </Button>
      </div>
      {water && <WaterReminder reminder={water} gardenId={gardenId} />}
    </>
  )
}
