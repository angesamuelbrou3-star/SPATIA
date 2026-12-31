import { catalog, conflict, footprint, place, price, type Kind, type Scene } from './scene'

export interface Plan {
  name: string
  description: string
  floor: string
  wall: string
  items: [Kind, number, number, number, string][]
}
export interface Design {
  budget: number | null
  plans: Plan[]
}

export function arrange(base: Scene, plan: Plan, budget: number | null) {
  const scene: Scene = {
    ...base, budget: Math.min(budget ?? base.budget, base.budget), floor: plan.floor, wall: plan.wall,
    items: base.items.map(item => ({ ...item })),
  }
  const skipped: string[] = []
  for (const [kind, x, z, turn, color] of plan.items) {
    const item = place(scene, kind, false, turn, color)
    if (!item || price(scene) + catalog[kind][4] > scene.budget) {
      skipped.push(catalog[kind][0])
      continue
    }
    const [w,d] = footprint(item)
    const target = {
      ...item,
      x: Math.min(scene.width-w/2,Math.max(w/2,x*scene.width)),
      z: Math.min(scene.depth-d/2,Math.max(d/2,z*scene.depth)),
    }
    scene.items.push(conflict(scene,target) ? item : target)
  }
  return { scene, skipped, plan, total: price(scene) }
}
