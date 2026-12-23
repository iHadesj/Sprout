import { describe, expect, it } from 'vitest'
import { SkinnedMesh, Vector3 } from 'three'
import { fawnGeometry } from './fawnGeometry'
import { actPose, actSeconds, FAWN_ACTS, gallopPose, hopPose, type FawnPose } from './fawnMotion'
import { applyPose, BONE_NAMES, buildBones, type BoneName } from './fawnSkeleton'

const AHEAD = { yaw: 0, pitch: 0 }

/** Onde vai parar um ponto desenhado em relação a um osso, com o corpo na pose. */
function where(name: BoneName, local: Vector3, pose: FawnPose) {
  const bones = buildBones()
  applyPose(bones, pose, AHEAD)
  bones.bone.body.updateMatrixWorld(true)
  return local.clone().applyMatrix4(bones.bone[name].matrixWorld)
}

describe('pele do cervinho', () => {
  for (const festive of [false, true]) {
    const { body } = fawnGeometry(festive)
    const label = festive ? 'natal' : 'normal'

    it(`${label}: nenhum ponto perdido e os pesos somam 1`, () => {
      const position = body.getAttribute('position')
      const weight = body.getAttribute('skinWeight')
      const index = body.getAttribute('skinIndex')
      let bad = 0
      for (let i = 0; i < position.count; i++) {
        const sum = weight.getX(i) + weight.getY(i) + weight.getZ(i) + weight.getW(i)
        if (!Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i)) || Math.abs(sum - 1) > 1e-3) bad++
        if (Math.max(index.getX(i), index.getY(i), index.getZ(i), index.getW(i)) >= BONE_NAMES.length) bad++
      }
      expect(bad).toBe(0)
    })

    it(`${label}: os cascos encostam no chão e o tamanho cabe no orçamento`, () => {
      body.computeBoundingBox()
      expect(body.boundingBox!.min.y).toBeCloseTo(0, 2)
      expect(body.getAttribute('position').count / 3).toBeLessThan(9000)
    })
  }

  it('na pose de desenho os ossos não deslocam a pele', () => {
    const { body } = fawnGeometry()
    const bones = buildBones()
    const mesh = new SkinnedMesh(body)
    mesh.add(bones.bone.body)
    mesh.bind(bones.skeleton)
    mesh.updateMatrixWorld(true)
    const before = new Vector3()
    const after = new Vector3()
    for (let i = 0; i < body.getAttribute('position').count; i += 97) {
      before.fromBufferAttribute(body.getAttribute('position'), i)
      mesh.applyBoneTransform(i, after.copy(before))
      expect(after.distanceTo(before)).toBeLessThan(1e-5)
    }
  })
})

describe('ossos na pose', () => {
  const sole = new Vector3(0, -0.028, 0)

  it('a sola que os ossos desenham é a que a conta dos cascos promete: nada afunda', () => {
    const poses = [0, 0.1, 0.3, 0.5, 0.7, 0.9].flatMap((u) => [hopPose(u, 0.065), gallopPose(u)])
    for (const act of FAWN_ACTS) for (let t = 0; t < actSeconds(act); t += 0.1) poses.push(actPose(act, t))
    for (const pose of poses) for (let i = 0; i < 4; i++) expect(where(`hoof${i}` as BoneName, sole, pose).y).toBeGreaterThan(-0.004)
  })

  it('pastando, o focinho chega na grama sem entrar no chão', () => {
    const mouth = new Vector3(0, 0.012, 0.096)
    const eating = where('head', mouth, actPose('pastando', 2.15))
    expect(eating.y).toBeLessThan(0.03)
    expect(eating.y).toBeGreaterThan(0)
    // e em pé a cabeça está lá em cima
    expect(where('head', mouth, actPose('pastando', 0)).y).toBeGreaterThan(0.33)
  })
})
