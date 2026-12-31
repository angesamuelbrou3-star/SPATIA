import { test, expect } from '@playwright/test'
import { emptyScene, issue, place } from '../src/features/studio/scene'
import { arrange } from '../src/features/studio/planner'

test('un plan Qwen respecte le budget et déplace les ajouts en conflit sans modifier l’original', () => {
  const base = emptyScene()
  const desk = place(base,'desk',true)!
  desk.x = 2.5
  desk.z = 2
  base.items.push(desk)
  const choice = arrange(base, {
    name:'Lecture', description:'Bureau', wall:'#ffffff', floor:'#aaaabb',
    items:[['chair',.5,.5,0,'#ffffaa'],['bed',.5,.5,0,'#cccccc']],
  },80)
  expect(choice.total).toBe(65)
  expect(choice.skipped).toEqual(['Lit'])
  expect(issue(choice.scene)).toBe('')
  expect(base.items).toEqual([desk])
  expect(choice.scene.confirmed).toBe(false)
})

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
  const option = arrange(scene, {
    name:'Salon', description:'Coin vert', wall:'#ffffff', floor:'#aaaaaa',
    items:[['pottedplant',.8,.8,0,'#00ff00'],['desk',.5,.5,0,'#aaaaaa']],
  },1500)
  expect(issue(option.scene)).toBe('')
  expect(option.total).toBe(100)
  expect(option.scene.items[0]).toEqual(sofa)
  expect(option.skipped).toEqual(['Bureau'])
  expect(scene.items).toHaveLength(2)
})
