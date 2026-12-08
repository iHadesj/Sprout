// Na visita ao jardim de um amigo: o recado de água que aparece nas pausas dele.
// Sem recado: um link "Deixar um recado de água". Com recado: a frase, "trocar" e "tirar".
// Escrevendo: o campo (até 80 letras) e "Salvar". O banco confere amizade e tamanho.
import { useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Button } from '../../components/Button'
import { DropletIcon } from '../../components/icons/droplet'
import { popIn } from '../../lib/motion'
import { toast } from '../../lib/toast'
import { useSetWaterNote, useWaterNoteTo } from './queries'
import styles from './WaterNoteForm.module.css'

const NOTE_MAX = 80

export function WaterNoteForm({ userId, handle }: { userId: string; handle: string }) {
  const current = useWaterNoteTo(userId)
  const save = useSetWaterNote(userId)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')

  // sem a migration no banco ainda (ou sem amizade), o recado não aparece
  if (!current.isSuccess) return null

  function edit() {
    setText(current.data ?? '')
    setEditing(true)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const removing = text.trim() === ''
    save.mutate(text, {
      onSuccess: () => {
        setEditing(false)
        toast.success(removing ? `Recado tirado das pausas de ${handle}` : `${handle} vai ver o recado nas pausas`)
      },
      onError: (error) => toast.error(error.message),
    })
  }

  function remove() {
    save.mutate('', {
      onSuccess: () => toast.success(`Recado tirado das pausas de ${handle}`),
      onError: (error) => toast.error(error.message),
    })
  }

  return (
    <div className={styles.water}>
      <AnimatePresence mode="wait" initial={false}>
        {editing ? (
          <motion.form key="edit" className={styles.row} onSubmit={submit} variants={popIn} initial="hidden" animate="show" exit="exit">
            <label className={styles.field}>
              <span className={styles.label}>Recado de água pras pausas de {handle}</span>
              <input
                className="field-input"
                value={text}
                maxLength={NOTE_MAX}
                placeholder="vai beber água"
                onChange={(event) => setText(event.target.value)}
                autoFocus
              />
              <span className={`mono ${styles.count}`} aria-hidden="true">
                {NOTE_MAX - text.length}
              </span>
            </label>
            <div className={styles.actions}>
              <Button type="submit" busy={save.isPending} icon={<DropletIcon size={16} />}>
                Salvar
              </Button>
              <Button variant="quiet" size="sm" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
            </div>
          </motion.form>
        ) : current.data ? (
          <motion.div key="note" className={styles.current} variants={popIn} initial="hidden" animate="show" exit="exit">
            <p>
              <span className={styles.label}>nas pausas de {handle}</span>
              <q className={styles.quote}>{current.data}</q>
            </p>
            <div className={styles.actions}>
              <Button variant="quiet" size="sm" onClick={edit}>
                Trocar
              </Button>
              <Button variant="quiet" size="sm" busy={save.isPending} onClick={remove}>
                Tirar
              </Button>
            </div>
          </motion.div>
        ) : (
          <motion.div key="empty" variants={popIn} initial="hidden" animate="show" exit="exit">
            <Button variant="quiet" size="sm" icon={<DropletIcon size={15} />} onClick={edit}>
              Deixar um recado de água
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
