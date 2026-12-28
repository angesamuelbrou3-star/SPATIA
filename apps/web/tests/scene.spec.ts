import { test, expect } from '@playwright/test'
import { emptyScene, issue, place, proposals, price } from '../src/features/studio/scene'

test('la rotation change le volume occupé et les meubles existants restent en place', () => {
  const scene = emptyScene()
  const sofa = place(scene,'sofa',true)!
  sofa.x = sofa.z = 1.2
  scene.items.push(sofa)
  const chair = place(scene,'chair')!
  chair.x = 1.2
  chair.z = 2
  scene.items.push(chair)
  expect(issue(scene)).toBe('')
  sofa.turn = 1
  expect(issue(scene)).toContain('Chevauchement')
  sofa.turn = 0
  scene.budget = 100
  for (const option of proposals(scene,'Salon')) {
    expect(issue(option.scene)).toBe('')
    expect(price(option.scene)).toBeLessThanOrEqual(100)
    expect(option.scene.items[0]).toEqual(sofa)
  }
  expect(scene.items).toHaveLength(2)
})
