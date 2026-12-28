<script setup lang="ts">
import { ref } from 'vue'
import { supabase } from '../../supabase'
import type { Draft } from './projects'

const props = defineProps<{ id: string }>()
const history = ref<(Draft & { revision: number, saved_at: string, archived: boolean })[]>([])
const loading = ref(false)
const failed = ref(false)
const more = ref(true)

async function load() {
  if (loading.value || !supabase) return
  loading.value = true
  const start = history.value.length
  const { data, error } = await supabase.from('project_versions').select('*')
    .eq('project_id', props.id).order('revision', { ascending: false }).range(start, start + 9)
    .returns<typeof history.value>()
  failed.value = !!error
  if (data) {
    history.value.push(...data)
    more.value = data.length === 10
  }
  loading.value = false
}
</script>

<template>
  <details @toggle="!history.length && ($event.target as HTMLDetailsElement).open && load()">
    <summary class="cursor-pointer">Historique du projet</summary>
    <ol class="max-h-48 overflow-auto text-sm">
      <li v-for="item in history" :key="item.revision" class="wrap-anywhere border-b border-line py-3">
        <strong>V{{ item.revision }} · {{ item.title }}</strong> — {{ item.room }}
        <p>{{ new Date(item.saved_at).toLocaleString('fr-FR') }} {{ item.archived ? '· Archivé' : '' }}</p>
        <p class="whitespace-pre-wrap">{{ item.notes }}</p>
      </li>
    </ol>
    <p v-if="failed" role="alert">Historique indisponible.</p>
    <button v-if="more" type="button" :disabled="loading" @click="load()">
      {{ loading ? 'Chargement…' : failed ? 'Réessayer' : 'Voir plus' }}
    </button>
  </details>
</template>
