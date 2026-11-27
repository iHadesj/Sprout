// Abre e fecha a janelinha flutuante do foco. Ela vive enquanto a tela de foco estiver aberta
// (passa pela revisão e pela pausa) e fecha sozinha quando a pessoa sai da tela. Se a pessoa
// fechar no X da própria janelinha, o estado volta a "fechada".
import { useCallback, useEffect, useState } from 'react'
import { openPictureInPicture } from '../../lib/pictureInPicture'

/** Tamanho inicial (a pessoa pode mudar): cabe o anel com o tempo e o nome do jardim. */
const WIDTH = 240
const HEIGHT = 240

export function useFloatingWindow() {
  const [win, setWin] = useState<Window | null>(null)

  const open = useCallback(async () => {
    const pip = await openPictureInPicture(WIDTH, HEIGHT)
    if (!pip) return
    // só limpa se ainda for esta: com dois cliques rápidos o Chrome fecha a primeira janela ao
    // abrir a segunda, e o aviso da primeira não pode fechar a segunda
    pip.addEventListener('pagehide', () => setWin((current) => (current === pip ? null : current)), { once: true })
    setWin(pip)
  }, [])

  const close = useCallback(() => setWin(null), [])

  // fechar = tirar do estado; quem fecha a janela de verdade é esta limpeza, que também roda
  // quando a tela de foco sai (navegou pra outra página)
  useEffect(() => {
    if (!win) return
    return () => win.close()
  }, [win])

  return { window: win, open, close }
}
