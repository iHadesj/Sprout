import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { armTargets, FOREARM, POUR_ROLL, restPose, solveElbow, stepSpring, UPPER_ARM } from './armRig'
import { WATER_ARRIVE_S, WATER_POUR_S, WATER_TILT_S, WATER_TOTAL_S } from './giftTiming'

describe('braço', () => {
  it('a pose de descanso tem os ossos do tamanho certo e a IK reproduz o cotovelo dela', () => {
    const rest = restPose(3)
    expect(rest.elbow.distanceTo(rest.wrist)).toBeCloseTo(FOREARM, 5)
    expect(rest.shoulder.distanceTo(rest.elbow)).toBeCloseTo(UPPER_ARM, 5)
    const elbow = new Vector3()
    solveElbow(rest.shoulder, rest.wrist.clone(), rest.pole, elbow)
    expect(elbow.distanceTo(rest.elbow)).toBeLessThan(1e-6)
  })

  it('osso nunca estica: pulso longe demais é puxado até onde o braço alcança', () => {
    const rest = restPose(3)
    const elbow = new Vector3()
    for (const wrist of [new Vector3(0.4, 2.6, 0.3), new Vector3(-0.3, 3.2, 0.5), new Vector3(0, -5, 0)]) {
      solveElbow(rest.shoulder, wrist, rest.pole, elbow)
      expect(elbow.distanceTo(rest.shoulder)).toBeCloseTo(UPPER_ARM, 4)
      expect(elbow.distanceTo(wrist)).toBeCloseTo(FOREARM, 4)
    }
  })

  it('o cotovelo dobra sempre pro mesmo lado (o do pole)', () => {
    const rest = restPose(3)
    const elbow = new Vector3()
    for (const dx of [-0.3, 0, 0.3]) {
      const wrist = rest.wrist.clone().add(new Vector3(dx, 0.2, 0))
      solveElbow(rest.shoulder, wrist, rest.pole, elbow)
      const middle = wrist.clone().add(rest.shoulder).multiplyScalar(0.5)
      expect(elbow.clone().sub(middle).dot(rest.pole)).toBeGreaterThan(0)
    }
  })

  it('mola chega no alvo devagar e, pouco amortecida, passa um tico antes de assentar', () => {
    const s = { x: 1, v: 0 }
    let lowest = 1
    for (let i = 0; i < 300; i++) {
      stepSpring(s, 0, 1, 0.6, 1 / 60)
      lowest = Math.min(lowest, s.x)
    }
    expect(Math.abs(s.x)).toBeLessThan(0.01)
    expect(lowest).toBeLessThan(0) // passou do ponto (peso)
    expect(lowest).toBeGreaterThan(-0.15) // mas pouco
  })

  it('linha do tempo: recua antes de inclinar, inclina pra despejar, ombro chega antes da mão', () => {
    const sky = 6
    const before = armTargets(WATER_ARRIVE_S - 0.1, sky, false)
    expect(before.roll).toBeGreaterThan(0) // antecipação
    const pouring = armTargets(WATER_ARRIVE_S + WATER_TILT_S + WATER_POUR_S / 2, sky, false)
    expect(pouring.roll).toBeLessThan(-POUR_ROLL * 0.9)
    const arriving = armTargets(0.5, sky, false)
    expect(arriving.handLift).toBeGreaterThan(arriving.shoulderLift) // a mão vem atrás
    const end = armTargets(WATER_TOTAL_S, sky, false)
    expect(end.shoulderLift).toBeCloseTo(sky, 1)
    expect(end.roll).toBe(0)
  })
})
