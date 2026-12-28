import { reactive } from 'vue'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Draft, Project } from './projects'

interface Row extends Draft {
  id: string
  updated_at: string
  archived: boolean
  revision: number
}

function project(row: Row): Project {
  return { ...row, updated: Date.parse(row.updated_at) }
}

export function useCloud(client: SupabaseClient, userId: string) {
  const state = reactive({
    items: [] as Project[],
    unavailable: true,
    error: '',
    busy: false,
    load,
    save,
  })

  async function load() {
    if (state.busy) return
    state.busy = true
    state.error = ''
    try {
      const rows: Project[] = []
      const size = 100
      for (;;) {
        const { data, error } = await client.from('projects').select('*')
          .eq('owner_id', userId).order('updated_at', { ascending: false }).order('id')
          .range(rows.length, rows.length + size - 1).returns<Row[]>()
        if (error) throw error
        rows.push(...data.map(project))
        if (data.length < size) break
      }
      state.items = rows
      state.unavailable = false
    } catch {
      state.unavailable = true
      state.error = 'Chargement impossible. Vérifiez votre connexion.'
    } finally {
      state.busy = false
    }
  }

  async function save(draft: Draft, previous?: Project, archived = false) {
    if (state.busy || state.unavailable || !draft.title.trim()) return false
    state.busy = true
    state.error = ''
    try {
      const fields = { title: draft.title.trim(), notes: draft.notes.trim(), room: draft.room }
      const query = previous
        ? client.from('projects').update({ ...fields, archived }).eq('id', previous.id)
          .eq('owner_id', userId).eq('revision', previous.revision!)
        : client.from('projects').insert(fields)
      const { data, error } = await query.select().maybeSingle<Row>()
      if (error) throw error
      if (!data) {
        state.unavailable = true
        state.error = 'Projet modifié ailleurs. Fermez la fenêtre et rechargez la liste.'
        return false
      }
      state.items = [project(data), ...state.items.filter(item => item.id !== data.id)]
      return true
    } catch {
      state.error = 'Enregistrement non confirmé. Vérifiez votre connexion et rechargez la liste.'
      return false
    } finally {
      state.busy = false
    }
  }

  void load()
  return state
}
