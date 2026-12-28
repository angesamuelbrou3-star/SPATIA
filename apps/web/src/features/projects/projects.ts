import { defineStore } from 'pinia'
import { ref } from 'vue'

export const rooms = ['Salon', 'Chambre', 'Cuisine', 'Bureau', 'Salle à manger', 'Autre'] as const
export interface Draft {
  title: string
  room: typeof rooms[number]
  notes: string
}
export interface Project extends Draft {
  revision?: number
  id: string
  updated: number
  archived: boolean
}

const key = 'spatia.projects.v1'

function isProject(value: unknown): value is Project {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<Project>
  return typeof item.id === 'string' && typeof item.title === 'string' &&
    typeof item.notes === 'string' && typeof item.archived === 'boolean' &&
    typeof item.updated === 'number' && Number.isFinite(new Date(item.updated).getTime()) &&
    item.room !== undefined && rooms.includes(item.room)
}

const localProjects = {
  read(): Project[] {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(data) || !data.every(isProject)) throw new Error('Invalid project data')
    return data
  },
  write(items: Project[]) {
    localStorage.setItem(key, JSON.stringify(items))
  },
}

export const useProjects = defineStore('projects', () => {
  const items = ref<Project[]>([])
  const unavailable = ref(false)
  const error = ref('')

  function load() {
    try {
      items.value = localProjects.read()
      unavailable.value = false
      error.value = ''
    } catch {
      unavailable.value = true
      error.value = 'Lecture impossible. Vérifiez le stockage du navigateur. Les données n’ont pas été remplacées.'
    }
  }

  function save(draft: Draft, previous?: Project, archived = false): boolean {
    if (unavailable.value || !draft.title.trim()) return false
    try {
      const current = localProjects.read()
      if (previous && !current.some(p => p.id === previous.id && p.updated === previous.updated)) {
        items.value = current
        error.value = 'Projet modifié dans un autre onglet. Fermez cette fenêtre et rouvrez le projet.'
        return false
      }
      const project: Project = {
        id: previous?.id ?? crypto.randomUUID(), updated: Date.now(), archived,
        title: draft.title.trim(), room: draft.room, notes: draft.notes.trim(),
      }
      const next = [project, ...current.filter(p => p.id !== project.id)]
      localProjects.write(next)
      items.value = next
      error.value = ''
      return true
    } catch {
      error.value = 'Enregistrement impossible. Vérifiez l’espace disponible et les autorisations du navigateur.'
      return false
    }
  }

  load()
  return { items, unavailable, error, save, load, busy: false }
})
