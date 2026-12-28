<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import type { SupabaseClient } from '@supabase/supabase-js'
import { catalog, type Kind } from './scene'

interface Analysis {
  objects: { kind: Kind, score: number, box: [number,number,number,number] }[]
  relative_depth_png: string
}
const props = defineProps<{ path: string, client: SupabaseClient, disabled: boolean }>()
defineEmits<{ add: [kind: Kind] }>()
const result = ref<Analysis>()
const source = ref('')
const depth = ref(false)
const error = ref('')
const controller = new AbortController()

async function run() {
  error.value = ''
  try {
    const { data, error: failure } = await props.client.storage.from('room-photos').download(props.path)
    if (controller.signal.aborted) return
    if (failure) {
      error.value = 'Photo indisponible dans ce projet.'
      return
    }
    URL.revokeObjectURL(source.value)
    source.value = URL.createObjectURL(data)
    const response = await fetch('http://127.0.0.1:8017/v1/analysis', {
      method: 'POST', headers: { 'X-Spatia': 'studio', 'Content-Type': 'image/webp' },
      body: data, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
    })
    if (!response.ok) {
      error.value = response.status === 429 ? 'Analyse déjà en cours. Réessayez dans un instant.'
        : response.status === 422 ? 'Photo incompatible. Choisissez une autre vue.' : 'Échec de l’analyse locale.'
      return
    }
    result.value = await response.json()
  } catch {
    error.value = 'Service IA inaccessible. Démarrez le service local sur le port 8017 et ouvrez SPATIA sur le port 5173.'
  }
}
onMounted(run)
onUnmounted(() => {
  controller.abort()
  URL.revokeObjectURL(source.value)
})
</script>

<template>
  <section class="card my-5 grid gap-5 p-5 sm:grid-cols-2">
    <div v-if="source" class="relative self-start">
      <img :src="source" class="w-full rounded-lg" alt="Photographie de la pièce">
      <img v-if="result && depth" :src="`data:image/png;base64,${result.relative_depth_png}`"
        alt="Profondeur relative" class="absolute inset-0 size-full rounded-lg">
      <template v-if="result && !depth">
        <span v-for="({box}, index) in result.objects" :key="index" class="absolute border-2 border-amber-300"
          :style="{left:`${100*box[0]}%`,top:`${100*box[1]}%`,width:`${100*(box[2]-box[0])}%`,height:`${100*(box[3]-box[1])}%`}">
          <span class="bg-ink px-1 text-white">{{ index+1 }}</span>
        </span>
      </template>
    </div>
    <div>
      <h2>Lecture de la photo</h2>
      <p v-if="error" role="alert">{{ error }} <button class="underline" @click="run">Réessayer</button></p>
      <p v-else-if="!result" role="status">Détection du mobilier et calcul de la profondeur…</p>
      <template v-else>
        <button class="underline" @click="depth = !depth">{{ depth ? 'Voir les objets' : 'Voir la profondeur' }}</button>
        <p class="mb-3 text-sm text-muted">Clair = plutôt proche. Les distances ne sont pas mesurées. Vérifiez les suggestions : chaque ajout utilise des dimensions et un emplacement indicatifs à corriger.</p>
        <p v-if="!result.objects.length">Aucun mobilier reconnu avec assez de confiance. Ajoutez-le manuellement.</p>
        <button v-for="(entry,index) in result.objects" :key="index" :disabled="disabled"
          class="mr-2 mb-2 rounded-lg border border-line px-3 text-sm" @click="$emit('add', entry.kind)">
          + {{ index+1 }} · {{ catalog[entry.kind][0] }} (score {{ Math.round(entry.score*100) }} %)
        </button>
      </template>
    </div>
  </section>
</template>
