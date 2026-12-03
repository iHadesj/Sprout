// "Quem está focando agora": amigos com um foco rodando, cada um com o "Focar junto" (começa um
// foco seu, no jardim escolhido, na hora). Sem chat e sem pontos: focar junto não faz nada
// crescer além do foco de cada um. Se as sessões se cruzarem 10 min ou mais, vira "focaram
// juntos" no mural (quem decide é o servidor).
import { motion } from 'motion/react'
import { Button } from '../../components/Button'
import type { FriendFocusing } from '../../lib/api'
import { fadeUp } from '../../lib/motion'
import { useStartFocus } from '../focus/startFocus'
import { useFriendsFocusing } from './queries'
import styles from './FocusingNow.module.css'

const until = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

/** `gardenId`: onde o seu foco começa (o jardim que está na tela). */
export function FocusingNow({ gardenId }: { gardenId: string }) {
  const focusing = useFriendsFocusing()
  const startFocus = useStartFocus()
  const list = (focusing.data ?? []).slice(0, 3)
  if (list.length === 0) return null
  return (
    <motion.ul className={styles.list} variants={fadeUp} aria-label="Amigos focando agora">
      {list.map((f: FriendFocusing) => (
        <li key={f.user_id} className={styles.item}>
          <span className={styles.live} style={{ background: f.garden_color }} aria-hidden="true" />
          <span>
            {f.username ? `@${f.username}` : 'Um amigo'} tá focando em {f.garden_name} · até <span className="mono">{until(f.ends_at)}</span>
          </span>
          <Button size="sm" variant="secondary" onClick={() => startFocus(gardenId)}>
            Focar junto
          </Button>
        </li>
      ))}
    </motion.ul>
  )
}

/** Na tela de foco: uma linha parada (lá nada se mexe sozinho) com quem está focando junto. */
export function FocusingTogether({ active }: { active: boolean }) {
  const focusing = useFriendsFocusing(active)
  const names = (focusing.data ?? []).map((f) => (f.username ? `@${f.username}` : 'um amigo'))
  if (!active || names.length === 0) return null
  const who = names.length <= 2 ? names.join(' e ') : `${names.slice(0, 2).join(', ')} e mais ${names.length - 2}`
  return <p className={styles.together}>focando junto com {who}</p>
}
