// Ficha: o lembrete de água. Uma chave pra ligar o lembrete pra si mesma (texto padrão) e os
// recados que os amigos deixaram, cada um com "apagar". Recado de amigo aparece mesmo com a
// chave desligada: a chave é o lembrete seu; o recado é dele, e quem recebe decide apagar.
import { motion } from 'motion/react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { updateProfile } from '../../lib/api'
import { fadeUp } from '../../lib/motion'
import { toast } from '../../lib/toast'
import { profileKey } from '../account/queries'
import { useDismissWaterNote, useWaterNotes } from './queries'
import { senderName } from './reminder'
import styles from './WaterSettings.module.css'

export function WaterSettings({ userId, on }: { userId: string; on: boolean }) {
  const queryClient = useQueryClient()
  const notes = useWaterNotes()
  const dismiss = useDismissWaterNote()
  const toggle = useMutation({
    mutationFn: (next: boolean) => updateProfile(userId, { water_reminder: next }),
    onSuccess: (profile) => queryClient.setQueryData(profileKey(userId), profile),
    onError: () => toast.error('Não deu pra salvar o lembrete de água.'),
  })
  const checked = toggle.isPending ? toggle.variables : on

  return (
    <motion.section className={styles.section} variants={fadeUp} aria-labelledby="agua">
      <h2 id="agua">Água nas pausas</h2>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={styles.switch}
        disabled={toggle.isPending}
        onClick={() => toggle.mutate(!on)}
      >
        <span className={styles.track} aria-hidden="true">
          <span className={styles.knob} />
        </span>
        Me lembrar de beber água nas pausas
      </button>

      {notes.data && notes.data.length > 0 && (
        <div className={styles.notes}>
          <p className={styles.kicker}>Recados de amigos</p>
          <ul>
            {notes.data.map((n) => (
              <li key={n.from_id}>
                <span className={styles.who}>{senderName({ id: n.from_id, username: n.from_username })}</span>
                <q className={styles.quote}>{n.note}</q>
                <Button
                  variant="quiet"
                  size="sm"
                  busy={dismiss.isPending && dismiss.variables === n.from_id}
                  onClick={() => dismiss.mutate(n.from_id, { onError: () => toast.error('Não deu pra apagar o recado.') })}
                >
                  Apagar
                </Button>
              </li>
            ))}
          </ul>
          <small>Aparecem nas suas pausas, mesmo com a chave desligada. Apagar tira o recado de vez.</small>
        </div>
      )}
    </motion.section>
  )
}
