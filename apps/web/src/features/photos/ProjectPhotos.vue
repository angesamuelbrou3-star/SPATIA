<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Project } from '../projects/projects'
import { normalize } from './normalize'

const localAnalysis = import.meta.env.DEV
const props = defineProps<{ project: Project, client: SupabaseClient }>()
defineEmits<{ close: [], analyze: [path: string], plan: [path: string] }>()
const bucket = props.client.storage.from('room-photos')
const dialog = ref<HTMLDialogElement>()
const photos = ref<{ path: string, src: string }[]>([])
const busy = ref(false)
const error = ref('')
const status = ref('')
const offset = ref(0)
const more = ref(false)
const size = 4
let disposed = false

function clear() {
  photos.value.forEach(photo => URL.revokeObjectURL(photo.src))
  photos.value = []
}

async function load(start = 0) {
  busy.value = true
  error.value = ''
  clear()
  try {
    const { data, error: failure } = await bucket.list(props.project.id, {
      offset: start, limit: size + 1, sortBy: { column: 'created_at', order: 'desc' },
    })
    if (failure) throw failure
    offset.value = start
    more.value = data.length > size
    for (const file of data.slice(0, size)) {
      const path = `${props.project.id}/${file.name}`
      const result = await bucket.download(path)
      if (disposed) return
      if (result.error) throw result.error
      photos.value.push({ path, src: URL.createObjectURL(result.data) })
    }
  } catch {
    error.value = 'Chargement des photos impossible.'
  } finally {
    busy.value = false
  }
}

async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return
  busy.value = true
  status.value = error.value = ''
  try {
    const image = await normalize(file)
    if (disposed) return
    const result = await bucket.upload(`${props.project.id}/${crypto.randomUUID()}.webp`, image, {
      contentType: 'image/webp', cacheControl: '0',
    })
    if (result.error) {
      error.value = 'Import impossible. Vérifiez votre connexion et les droits du projet.'
      return
    }
    status.value = 'Photo enregistrée.'
    await load()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Import impossible.'
  } finally {
    busy.value = false
  }
}

async function remove(path: string) {
  if (!confirm('Supprimer définitivement cette photo du projet ?')) return
  busy.value = true
  status.value = error.value = ''
  try {
    const result = await bucket.remove([path])
    if (result.error || !result.data.length) throw new Error()
    status.value = 'Photo supprimée.'
    await load(photos.value.length === 1 ? Math.max(0, offset.value - size) : offset.value)
  } catch {
    error.value = 'Suppression non confirmée. Rechargez les photos.'
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  dialog.value?.showModal()
  void load()
})
onUnmounted(() => {
  disposed = true
  clear()
})
</script>

<template>
  <dialog ref="dialog" aria-labelledby="photos-title" class="w-[min(92vw,46rem)] p-6"
    @close="$emit('close')" @cancel="busy && $event.preventDefault()">
    <div class="flex items-center justify-between gap-4">
      <h2 id="photos-title" class="wrap-anywhere">Photos · {{ project.title }}</h2>
      <button :disabled="busy" @click="dialog?.close()">Fermer</button>
    </div>
    <p v-if="project.archived" class="mt-4">Restaurez le projet pour modifier ses photos.</p>
    <label v-else class="mt-5 block">Ajouter une photo privée (JPEG, PNG ou WebP, 12 Mo max.)
      <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="busy" @change="upload">
    </label>
    <p role="status" class="mt-4 text-sm">{{ busy ? 'Chargement…' : status }}</p>
    <div v-if="error" role="alert">{{ error }} <button class="underline" @click="load()">Actualiser</button></div>
    <p v-if="!busy && !error && !photos.length" class="text-muted">Aucune photo dans ce projet.</p>
    <div class="grid gap-4 sm:grid-cols-2">
      <figure v-for="(photo, index) in photos" :key="photo.path">
        <img class="aspect-video w-full rounded-lg bg-black/5 object-contain" :src="photo.src" :alt="`Vue ${offset + index + 1} de ${project.title}`">
        <div v-if="!project.archived" class="mt-2 flex flex-wrap justify-between gap-2">
          <button :disabled="busy" class="primary w-full" @click="$emit('plan', photo.path)">Imaginer cette pièce ↗</button>
          <button v-if="localAnalysis" :disabled="busy" class="text-sm underline" @click="$emit('analyze', photo.path)">Analyser en local</button>
          <button :disabled="busy" class="text-sm underline" @click="remove(photo.path)">Supprimer</button>
        </div>
      </figure>
    </div>
    <div class="flex justify-between">
      <button v-if="offset" :disabled="busy" @click="load(offset - size)">Précédentes</button>
      <button v-if="more" :disabled="busy" @click="load(offset + size)">Suivantes</button>
    </div>
  </dialog>
</template>
