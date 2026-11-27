// O que aparece na janelinha flutuante: o tempo do foco (ou da pausa) num anel, como na tela
// de foco, só que pequeno e por cima do VS Code, do PDF ou da aula. É desenhado pelo React do
// app (portal), então anda junto com o relógio de verdade, que roda num Web Worker e não para
// com a aba do Sprout escondida.
//
// O anel aqui não usa o `motion`: ele anima pelo requestAnimationFrame da aba principal, que
// para quando a aba está escondida — e esconder a aba é justamente o motivo da janelinha.
// O traço anda com uma `transition` de CSS, que roda na própria janelinha.
import { formatClock } from '../../lib/format'
import { useFocusStore } from '../../stores/focusStore'
import { remainingMs } from './timerMachine'
import styles from './FloatingTimer.module.css'

const R = 46
const LENGTH = 2 * Math.PI * R

const MESSAGE: Record<string, [string, string]> = {
  review: ['Acabou o foco', 'Volte pro Sprout pra responder.'],
  idle: ['Pronto', 'O próximo foco começa no Sprout.'],
  failed: ['A planta morreu', 'Essa sessão acabou.'],
  invalid: ['Sessão inválida', 'Essa sessão não contou.'],
}

export function FloatingTimer({ gardenName }: { gardenName: string }) {
  const timer = useFocusStore((s) => s.timer)
  const running = timer.phase === 'focus' || timer.phase === 'break'

  if (!running) {
    const [title, text] = MESSAGE[timer.phase] ?? MESSAGE.idle
    return (
      <main className={styles.pip}>
        <p className={styles.garden}>{gardenName}</p>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.caption}>{text}</p>
      </main>
    )
  }

  const total = timer.phase === 'focus' ? timer.focusMs : timer.breakTotalMs
  const left = remainingMs(timer)
  const progress = Math.min(1, Math.max(0, left / total))
  const label = formatClock(left)

  return (
    <main className={styles.pip} data-tone={timer.phase}>
      <div className={styles.timer}>
        <svg className={styles.ring} viewBox="0 0 100 100" aria-hidden="true">
          <circle className={styles.track} cx="50" cy="50" r={R} />
          <circle
            className={styles.fill}
            cx="50"
            cy="50"
            r={R}
            strokeDasharray={LENGTH}
            strokeDashoffset={LENGTH * (1 - progress)}
            transform="rotate(-90 50 50)"
          />
        </svg>
        <span className={styles.text}>
          <span className={`mono ${styles.time}`} role="timer" aria-label={label}>
            {label}
          </span>
          <span className={styles.caption}>{timer.phase === 'focus' ? gardenName : 'pausa'}</span>
        </span>
      </div>
    </main>
  )
}
