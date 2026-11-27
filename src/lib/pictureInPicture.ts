// Janelinha flutuante (Document Picture-in-Picture): uma janela pequena que fica por cima de
// qualquer outro app, com HTML de verdade dentro. Só Chrome e Edge no computador têm; nos
// outros navegadores `pictureInPictureSupported()` é false e o botão nem aparece.
//
// A janela nasce em branco: os estilos do app (tokens, fontes, CSS dos componentes) são
// copiados pra ela, e o conteúdo é desenhado pelo React daqui mesmo, com um portal
// (`createPortal(..., janela.document.body)`). Por isso ela atualiza junto com o app.

export function pictureInPictureSupported(): boolean {
  return typeof window !== 'undefined' && 'documentPictureInPicture' in window
}

/**
 * Abre a janelinha (precisa ser chamada num clique) e devolve ela, ou null se o navegador não
 * deixar. Se já tiver uma aberta, devolve a mesma.
 */
export async function openPictureInPicture(width: number, height: number): Promise<Window | null> {
  const api = window.documentPictureInPicture
  if (!api) return null
  if (api.window) return api.window
  try {
    const pip = await api.requestWindow({ width, height })
    pip.document.title = document.title
    pip.document.documentElement.lang = document.documentElement.lang
    copyStyles(document, pip.document)
    return pip
  } catch {
    return null // sem clique, recusado ou fechado no meio
  }
}

/** Copia todas as folhas de estilo da página pra outra janela. */
function copyStyles(from: Document, to: Document) {
  for (const sheet of Array.from(from.styleSheets)) {
    try {
      const style = to.createElement('style')
      style.textContent = Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')
      to.head.append(style)
    } catch {
      // folha de outro domínio (o navegador não deixa ler as regras): vai pelo link mesmo
      if (!sheet.href) continue
      const link = to.createElement('link')
      link.rel = 'stylesheet'
      link.href = sheet.href
      to.head.append(link)
    }
  }
}
