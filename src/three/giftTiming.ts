// Relógio da animação de regar, num arquivo sem three.js: as telas usam pra saber quando a água
// chega no chão (e só então o verde volta e a seca vira broto) sem baixar a cena 3D junto.
// As fases são alvos: quem leva o braço de uma pra outra são molas (armRig.ts), então os
// movimentos se sobrepõem um pouco nas trocas, como gente.

/** O braço desce do céu com o regador e assenta. */
export const WATER_ARRIVE_S = 1.7
/** Recua um tico (antecipação) e gira o antebraço até a água sair. */
export const WATER_TILT_S = 0.7
/** Tempo despejando água (o braço vai andando um pouco pela ilha). */
export const WATER_POUR_S = 2.6
/** Desgira o antebraço e o regador balança até parar. */
export const WATER_UNTILT_S = 0.7
/** Sobe de volta pro céu. */
export const WATER_LEAVE_S = 1.6
export const WATER_TOTAL_S = WATER_ARRIVE_S + WATER_TILT_S + WATER_POUR_S + WATER_UNTILT_S + WATER_LEAVE_S

/**
 * Quando a terra já está molhada o bastante pra cena mostrar o cuidado: o amarelado começa a
 * sair e a seca vira broto. Um pouco depois das primeiras gotas tocarem o chão.
 */
export const WATER_LANDS_MS = Math.round((WATER_ARRIVE_S + WATER_TILT_S + 1.0) * 1000)
