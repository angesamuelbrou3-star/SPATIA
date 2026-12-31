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

// Projets créés avant que la connexion soit obligatoire.
export const localProjects = {
  read(): Project[] {
    try {
      const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      return Array.isArray(data) && data.every(isProject) ? data : []
    } catch {
      return []
    }
  },
  remove(id: string) {
    localStorage.setItem(key, JSON.stringify(this.read().filter(item => item.id !== id)))
  },
}
