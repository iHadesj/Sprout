import { ArrowRightIcon } from '../../components/icons/arrow-right'
import { Button } from '../../components/Button'
import type { RatingResult } from '../../lib/api'
import { formatClock } from '../../lib/format'
import { ResultSummary } from './ResultSummary'
import { TimerLabel } from './TimerLabel'
import { remainingMs, type TimerState } from './timerMachine'
import styles from './FocusScreen.module.css'

interface BreakPanelProps {
  timer: TimerState
  result: RatingResult | null
  onSkip: () => void
}

export function BreakPanel({ timer, result, onSkip }: BreakPanelProps) {
  const long = timer.breakTotalMs > timer.breakMs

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
    </>
  )
}
