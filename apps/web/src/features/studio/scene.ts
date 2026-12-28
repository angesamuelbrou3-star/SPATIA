export const catalog = {
  sofa: ['Canapé', 2, .9, .85, 550],
  chair: ['Chaise', .48, .5, .9, 65],
  diningtable: ['Table', 1.25, .75, .76, 210],
  bed: ['Lit', 1.6, 2, .85, 420],
  pottedplant: ['Plante', .45, .45, .8, 35],
  tvmonitor: ['Écran sur pied', 1.1, .35, .95, 320],
  desk: ['Bureau', 1.2, .65, .75, 180],
  shelf: ['Bibliothèque', .9, .35, 1.85, 140],
} as const

export type Kind = keyof typeof catalog
export interface Furniture {
  id: string
  kind: Kind
  x: number
  z: number
  width: number
  depth: number
  height: number
  turn: number
  color: string
  existing: boolean
}
export interface Scene {
  schema: 1
  width: number
  depth: number
  height: number
  confirmed: boolean
  wall: string
  floor: string
  budget: number
  items: Furniture[]
}
export const emptyScene = (): Scene => ({
  schema: 1, width: 5, depth: 4, height: 2.5, confirmed: false,
  wall: '#eee9dc', floor: '#c9b595', budget: 1500, items: [],
})

export function footprint(item: Furniture) {
  return item.turn % 2 ? [item.depth, item.width] as const : [item.width, item.depth] as const
}

const dimension = (v: number) => Number.isFinite(v) && v >= .1 && v <= 30
const color = (v: string) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
export function validScene(scene: Scene) {
  return scene && scene.schema === 1 && typeof scene.confirmed === 'boolean' &&
    [scene.width, scene.depth, scene.height].every(dimension) &&
    color(scene.wall) && color(scene.floor) && Number.isFinite(scene.budget) && scene.budget >= 0 &&
    Array.isArray(scene.items) && scene.items.length <= 60 && scene.items.every(i =>
      i && typeof i.id === 'string' && typeof i.kind === 'string' && Object.hasOwn(catalog, i.kind) &&
      [i.width, i.depth, i.height].every(dimension) && Number.isFinite(i.x) && Number.isFinite(i.z) &&
      [0, 1, 2, 3].includes(i.turn) && typeof i.existing === 'boolean' && color(i.color)) &&
    new Set(scene.items.map(i => i.id)).size === scene.items.length
}

export function conflict(scene: Scene, item: Furniture) {
  const [w, d] = footprint(item)
  const eps = 1e-6
  if (item.x < w/2 - eps || item.x + w/2 > scene.width + eps ||
      item.z < d/2 - eps || item.z + d/2 > scene.depth + eps || item.height > scene.height)
    return `${catalog[item.kind][0]} hors de la pièce`
  for (const other of scene.items) {
    if (item.id === other.id) continue
    const [ow, od] = footprint(other)
    if (Math.abs(item.x - other.x) < (w + ow)/2 - eps && Math.abs(item.z - other.z) < (d + od)/2 - eps)
      return `Chevauchement : ${catalog[item.kind][0]} / ${catalog[other.kind][0]}`
  }
  return ''
}

export function issue(scene: Scene) {
  if (!validScene(scene)) return 'Vérifiez les chiffres : dimensions de 0,1 à 30 m et budget positif ou nul.'
  for (const item of scene.items) {
    const error = conflict(scene, item)
    if (error) return error
  }
  return ''
}

export function price(scene: Scene) {
  return scene.items.reduce((sum, item) => sum + (item.existing ? 0 : catalog[item.kind][4]), 0)
}

export function place(scene: Scene, kind: Kind, existing = false, turn = 0, tint = '#937456') {
  if (scene.items.length >= 60) return
  const [, width, depth, height] = catalog[kind]
  const item = { id: crypto.randomUUID(), kind, width, depth, height, existing, turn, color: tint, x: 0, z: 0 }
  const [w, d] = footprint(item)
  if (height > scene.height || w > scene.width || d > scene.depth) return
  const edges = scene.items.map(other => {
    const [ow, od] = footprint(other)
    return [other.x + ow/2 + .1, other.z + od/2 + .1] as const
  })
  const xs = [0, ...edges.map(e => e[0]), scene.width - w]
  const zs = [0, ...edges.map(e => e[1]), scene.depth - d]
  if (turn === 1) xs.reverse()
  if (turn === 2) zs.reverse()
  for (const z of zs) for (const x of xs) {
    item.x = Math.round((x + w/2) * 1000) / 1000
    item.z = Math.round((z + d/2) * 1000) / 1000
    if (!conflict(scene, item)) return item
  }
}

const styles = [
  ['Lin naturel', '#f1ecdf', '#d6ba95', '#ac8765', 'Bois clair, tons chauds et mobilier le long du mur du fond.'],
  ['Jardin intérieur', '#ccd8c9', '#b79a74', '#496859', 'Verts sourds, orientation latérale et touche végétale.'],
  ['Terre cuite', '#efdbce', '#a58168', '#a85536', 'Accents argile et mobilier orienté vers le fond.'],
] as const

export function proposals(scene: Scene, room: string) {
  const main: Kind = room === 'Chambre' ? 'bed' : room === 'Bureau' ? 'desk'
    : room === 'Salle à manger' || room === 'Cuisine' ? 'diningtable' : 'sofa'
  return styles.map(([name, wall, floor, tint, description], turn) => {
    const next: Scene = { ...scene, wall, floor, items: scene.items.map(i => ({ ...i })) }
    const skipped: string[] = []
    const additions: Kind[] = [main, turn === 1 ? 'pottedplant' : turn === 2 ? 'shelf' : 'chair']
    for (const kind of additions) {
      if (next.items.some(i => i.kind === kind)) continue
      const item = place(next, kind, false, turn, tint)
      if (item && price(next) + catalog[kind][4] <= scene.budget) next.items.push(item)
      else skipped.push(catalog[kind][0])
    }
    return { name, description, scene: next, skipped }
  })
}
