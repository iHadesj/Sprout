// Centro da página principal: o nome do jardim (com a árvore da vez num kicker em cima), a ilha
// 3D grande do jardim escolhido (sobre uma mancha de papel que respira), "hoje" e "sequência" em
// pedrinhas encostadas na ilha, os jardins num arco logo abaixo e o "Começar foco · N min"
// (um clique), que é o maior botão da tela e o único verde da dobra.
// No celular, quando o botão sai da tela ao rolar, uma cópia dele gruda no rodapé.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Link } from 'react-router'
import { ChevronRightIcon } from '../../components/icons/chevron-right'
import { PlayIcon } from '../../components/icons/play'
import { Button } from '../../components/Button'
import { GrowthRuler } from '../../components/GrowthRuler'
import { useIconHover } from '../../components/iconHover'
import { Blob } from '../../components/organic/Blob'
import { Magnetic } from '../../components/organic/Magnetic'
import { Orbit } from '../../components/organic/Orbit'
import type { Garden, GardenFlower, Plant } from '../../lib/api'
import { fadeUp, popIn, spring, stagger, swap } from '../../lib/motion'
import type { GiftShow } from '../../three/GiftEffects'
import { useStartFocus } from '../focus/startFocus'
import type { HonestySeal } from '../stats/insights'
import { GardenStage } from './GardenStage'
import { speciesName, STAGE_LABEL, stageOf, summarizePlants } from './plants'
import styles from './FocusLauncher.module.css'

interface FocusLauncherProps {
  gardens: Garden[]
  garden: Garden
  plants: Plant[]
  neglected: boolean
  /** uma árvore morreu hoje neste jardim: chove na ilha */
  raining: boolean
  seal: HonestySeal | null
  onSelect: (id: string) => void
  /** presentes de amigos tocando na ilha */
  gifts?: GiftShow | null
  flowers?: GardenFlower[]
  /** as pedrinhas de hoje e da sequência */
  today: ReactNode
  streak: ReactNode
}

export function FocusLauncher({ gardens, garden, plants, neglected, raining, seal, onSelect, gifts = null, flowers, today, streak }: FocusLauncherProps) {
  const startFocus = useStartFocus()
  const { growing } = summarizePlants(plants)
  const start = () => startFocus(garden.id)
  const { ref: actionsRef, on: stuck } = useStuckOnMobile()
  const reduced = useReducedMotion()
  // close-up do cervinho: a moldura troca o esfumado reto pela vinheta elíptica. Atributo direto
  // no elemento, sem estado: trocar a máscara não re-renderiza nada (nem a cena 3D)
  const stageRef = useRef<HTMLDivElement>(null)
  const onCloseUp = useCallback((on: boolean) => {
    stageRef.current?.toggleAttribute('data-closeup', on)
  }, [])

  return (
    <motion.section className={styles.launcher} data-gifting={gifts ? '' : undefined} variants={stagger(0.06)} aria-labelledby="launcher-title">
      {/* Troca de jardim: o nome antigo sai em 120 ms e o novo entra (a cena troca na hora).
          O h1 vem antes no DOM (quem navega por títulos cai no nome e ouve o kicker logo depois);
          na tela o kicker fica em cima, no papel, e só o pé do nome morde o céu da ilha. */}
      <AnimatePresence mode="wait">
        <motion.header
          key={garden.id}
          className={styles.title}
          variants={swap}
          initial="hidden"
          animate="show"
          exit={reduced ? 'exitStill' : 'exit'}
        >
          <h1 id="launcher-title" style={{ '--chars': Math.max(20, Array.from(garden.name).length) } as CSSProperties}>
            {garden.name}
          </h1>
          <p className={styles.kicker}>
            {growing ? (
              <>
                <span>
                  {speciesName(growing, garden.biome)} · {STAGE_LABEL[stageOf(growing.growth)]}
                </span>
                <GrowthRuler growth={growing.growth} compact />
                <span className="visually-hidden">, crescimento {growing.growth} de 10</span>
              </>
            ) : (
              <span>O próximo foco planta uma semente</span>
            )}
            {neglected && <span className={styles.warn}>· folhas amarelando</span>}
          </p>
        </motion.header>
      </AnimatePresence>

      <div className={styles.stageWrap}>
        <Blob className={styles.blob} />
        <motion.div
          ref={stageRef}
          className={styles.stage}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ ...spring.soft, opacity: { duration: 0.3 } }}
        >
          <GardenStage
            garden={garden}
            plants={plants}
            neglected={neglected}
            raining={raining}
            seal={seal}
            gifts={gifts}
            flowers={flowers}
            compact
            onCloseUpChange={onCloseUp}
          />
        </motion.div>
        <div className={styles.today}>{today}</div>
        <div className={styles.streak}>{streak}</div>
      </div>

      {gardens.length > 1 && (
        <motion.div className={styles.chipsWrap} variants={stagger(0.05, 0.15)}>
          <GardenChips gardens={gardens} selected={garden.id} onSelect={onSelect} />
        </motion.div>
      )}

      <motion.div className={styles.actions} variants={fadeUp} ref={actionsRef}>
        <Magnetic className={styles.start}>
          <StartButton minutes={garden.focus_minutes} onClick={start} />
        </Magnetic>
        <OpenGarden id={garden.id} />
      </motion.div>

      <AnimatePresence>
        {stuck && (
          <motion.div
            key="sticky"
            className={styles.sticky}
            initial={{ opacity: 0, y: 30, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: spring.pop }}
            exit={{ opacity: 0, y: 20, transition: { duration: 0.15 } }}
          >
            <StartButton minutes={garden.focus_minutes} onClick={start} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  )
}

/** Setas que andam pelo grupo de jardins (radiogroup): pra frente ou pra trás. */
const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/**
 * Os jardins num arco, como um radiogroup de verdade (roving tabindex): o Tab entra só no
 * escolhido e sai do grupo inteiro; as setas trocam o jardim (e levam o foco junto), Home e End
 * vão pras pontas. O fundo de tinta do escolhido desliza até o chip clicado (layoutId).
 */
function GardenChips({ gardens, selected, onSelect }: { gardens: Garden[]; selected: string; onSelect: (id: string) => void }) {
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const current = Math.max(0, gardens.findIndex((g) => g.id === selected))
  const reduced = useReducedMotion()

  // celular: a fileira rola de lado; o escolhido entra na parte visível dela (só ela rola, a página não)
  useEffect(() => {
    const chip = buttons.current.get(selected)
    const row = chip?.closest<HTMLElement>('[role=radiogroup]')
    if (!chip || !row || row.scrollWidth <= row.clientWidth) return
    const left = chip.getBoundingClientRect().left - row.getBoundingClientRect().left
    const right = left + chip.offsetWidth
    if (left >= 0 && right <= row.clientWidth) return
    row.scrollTo({ left: row.scrollLeft + left - 16, behavior: reduced ? 'auto' : 'smooth' })
  }, [selected, reduced])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = gardens.length - 1
    let next: number | null = null
    if (event.key in STEP) next = (current + STEP[event.key] + gardens.length) % gardens.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    if (next === null) return
    event.preventDefault()
    const id = gardens[next].id
    onSelect(id)
    buttons.current.get(id)?.focus()
  }

  return (
    <Orbit className={styles.chips} role="radiogroup" aria-label="Jardim" bend={22} tilt={3} onKeyDown={onKeyDown}>
      {gardens.map((g, i) => {
        const on = g.id === selected
        return (
          <motion.button
            key={g.id}
            ref={(el) => {
              if (el) buttons.current.set(g.id, el)
              else buttons.current.delete(g.id)
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === current ? 0 : -1}
            // o nome inteiro: no title (passar o mouse) e no nome acessível (o texto do botão é inteiro, só o desenho corta)
            title={g.name}
            className={styles.chip}
            variants={popIn}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            onClick={() => onSelect(g.id)}
          >
            {on && <motion.span layoutId="garden-chip" className={styles.pill} transition={spring.snappy} aria-hidden="true" />}
            <span className={styles.dot} style={{ background: g.color }} aria-hidden="true" />
            <span className={styles.name}>{g.name}</span>
          </motion.button>
        )
      })}
    </Orbit>
  )
}

/**
 * O "Começar foco" da página e a cópia grudada do celular são o mesmo componente: mesmo rótulo,
 * mesma duração (dentro do botão que ela descreve) e o mesmo ícone.
 */
function StartButton({ minutes, onClick }: { minutes: number; onClick: () => void }) {
  return (
    <Button size="lg" icon={<PlayIcon size={20} />} onClick={onClick} whileTap={{ scale: 0.97 }}>
      Começar foco · <span className={`mono ${styles.minutes}`}>{minutes} min</span>
    </Button>
  )
}

/** Link quieto pra página do jardim; a setinha anima no hover (e no foco) do link inteiro. */
function OpenGarden({ id }: { id: string }) {
  const chevron = useIconHover(<ChevronRightIcon size={18} />)
  return (
    <Link to={`/jardim/${id}`} className={styles.open} {...chevron.hover}>
      Abrir jardim
      <span className={styles.chevron} aria-hidden="true">
        {chevron.node}
      </span>
    </Link>
  )
}

/**
 * Celular: o botão da página não está inteiro à vista? Então a cópia gruda no rodapé. Vale pros
 * dois lados: rolou e ele saiu por cima, ou chegou um bilhete de presente (ou um amigo focando)
 * e empurrou o botão pra baixo da navegação fixa. A faixa de baixo da tela que a navegação
 * ocupa não conta como "à vista": 110 px cobre a navegação (~80 px) mais a área segura do
 * iPhone; sem ela, a cópia só aparece um tico antes, grudada bem em cima do botão da página.
 * No desktop (ou com o botão à vista) fica só o da página.
 */
function useStuckOnMobile() {
  const ref = useRef<HTMLDivElement>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    // o ref fica no bloco de ações, mas quem conta é só o botão (o 1º filho): com o "Abrir
    // jardim" embaixo dele atrás da navegação, o botão ainda está à vista e não precisa de cópia
    const el = ref.current?.firstElementChild ?? ref.current
    if (!el) return
    const mobile = window.matchMedia('(max-width: 759px)')
    const observer = new IntersectionObserver(
      ([entry]) => {
        setOn(mobile.matches && entry.intersectionRatio < 0.99)
      },
      { rootMargin: '0px 0px -110px 0px', threshold: [0, 0.99] },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, on }
}
