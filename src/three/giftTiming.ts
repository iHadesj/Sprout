// Relógio da animação de regar, num arquivo sem three.js: as telas usam pra saber quando a água
// chega no chão (e só então o verde volta e a planta seca rebrota) sem baixar a cena 3D junto.

/** A mão desce do céu com o regador. */
export const WATER_ARRIVE_S = 1.4
/** Inclina o regador até a água sair. */
export const WATER_TILT_S = 0.5
/** Tempo despejando água (a mão vai andando um pouco pela ilha). */
export const WATER_POUR_S = 2.8
/** Desinclina e sobe de volta pro céu. */
export const WATER_LEAVE_S = 1.6
export const WATER_TOTAL_S = WATER_ARRIVE_S + WATER_TILT_S + WATER_POUR_S + WATER_LEAVE_S

/**
 * Quando a terra já está molhada o bastante pra cena mostrar o cuidado: o amarelado começa a
 * sair e a seca rebrota. Um pouco depois das primeiras gotas tocarem o chão.
 */
export const WATER_LANDS_MS = Math.round((WATER_ARRIVE_S + WATER_TILT_S + 1.1) * 1000)
