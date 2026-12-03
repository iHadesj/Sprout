// Quanto detalhe "de enfeite" a cena desenha (grama, flores do campo, folhagem baixa).
// Árvores, ilha e o que conta pro jogo não mudam: só a densidade do que forra o chão.
// Aparelho fraco (poucos núcleos ou pouca memória) fica com uns 60%: o campo continua
// cheio, só mais espaçado. O navegador que não informa nada é tratado como normal.

interface NavigatorWithMemory extends Navigator {
  /** só Chrome/Edge/Android informam (em GB, arredondado) */
  deviceMemory?: number
}

export function groundDetail(): number {
  if (typeof navigator === 'undefined') return 1
  const nav = navigator as NavigatorWithMemory
  const cores = nav.hardwareConcurrency ?? 8
  const memory = nav.deviceMemory ?? 8
  return cores <= 4 || memory <= 4 ? 0.6 : 1
}
