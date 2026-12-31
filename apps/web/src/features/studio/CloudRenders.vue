<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Project } from '../projects/projects'
import type { Scene } from './scene'

const props = defineProps<{
  client: SupabaseClient
  project: Project
  revision: number
  blocked: boolean
  direction?: Scene['direction']
}>()
const emit = defineEmits<{ generating: [value: boolean] }>()
type Render = { id: string, style: string, state: 'running' | 'failed' | 'ready', failure: string | null, src?: string }
const errors: Record<string,string> = {
  auth: 'Reconnectez-vous pour continuer.',
  quota: 'Quota atteint. Réessayez plus tard.',
  credentials: 'Accès Cloudflare refusé. Vérifiez les droits Workers AI du jeton.',
  not_configured: 'Cloudflare n’est pas configuré sur le serveur.',
  missing: 'Projet ou photo indisponible. Actualisez la galerie.',
  scene: 'Les dimensions de cette version doivent être confirmées.',
  input: 'Photo ou description non acceptée. Essayez une autre photo ou réduisez les notes.',
  storage: 'Le rendu n’a pas pu être enregistré.',
  provider: 'Cloudflare n’a pas fourni de rendu exploitable.',
  exists: 'Une génération existe déjà. Actualisez les résultats.',
  unknown: 'Résultat incertain. Actualisez avant toute nouvelle tentative.',
}
const expanded = defineModel<boolean>('expanded', { required: true })
const referencePath = defineModel<string>('referencePath')
const consent = ref(false)
const loading = ref(false)
const active = ref(false)
const error = ref('')
const files = ref<string[]>([])
const photo = ref('')
const preview = ref('')
const renders = ref<Render[]>([])
const current = ref(0)
const split = ref(45)
const images = computed(() => renders.value.filter(r => r.src))
const selected = computed(() => images.value[current.value])
const running = computed(() => active.value || renders.value.some(r => r.state === 'running' && r.style === 'scene'))
const failed = computed(() => renders.value.find(r => r.style === 'scene')?.state === 'failed')
const canRun = computed(() => !props.blocked && !props.project.archived && !!props.revision &&
  !!preview.value && consent.value && !loading.value && !running.value)
const needsSave = computed(() => props.blocked || !props.revision)
let disposed = false

watch([expanded, () => props.revision], ([open], previous) => {
  if (open && (!preview.value || previous?.[1] !== props.revision)) void load(true)
}, { immediate: true })
watch(needsSave, value => {
  if (value) consent.value = false
})

function clear() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
  for (const row of renders.value) if (row.src) URL.revokeObjectURL(row.src)
  renders.value = []
  current.value = 0
}
onUnmounted(() => {
  disposed = true
  clear()
})

async function results() {
  const { data, error: failure } = await props.client.from('ai_renders')
    .select('id,style,state,failure').eq('project_id',props.project.id)
    .eq('revision',props.revision).eq('brief_revision',props.project.revision!)
    .eq('photo',photo.value).order('created_at',{ascending:false}).returns<Render[]>()
  if (failure) throw failure
  if (disposed) return
  const previous = new Map(renders.value.map(row => [row.id,row.src]))
  renders.value = data
  current.value = 0
  for (const row of data) {
    row.src = previous.get(row.id)
    previous.delete(row.id)
  }
  for (const src of previous.values()) if (src) URL.revokeObjectURL(src)
  for (const row of renders.value) {
    if (row.state === 'ready') {
      if (row.src) continue
      const result = await props.client.storage.from('ai-renders').download(`${props.project.id}/${row.id}`)
      if (disposed) return
      if (result.error) throw result.error
      row.src = URL.createObjectURL(result.data)
    }
  }
}

async function load(list = false) {
  if (active.value || loading.value) return
  loading.value = true
  consent.value = false
  error.value = ''
  clear()
  const bucket = props.client.storage.from('room-photos')
  try {
    if (list) {
      const names: string[] = []
      for (let offset = 0; ; offset += 100) {
        const { data, error: failure } = await bucket.list(props.project.id, {
          limit:100, offset, sortBy:{column:'created_at',order:'desc'},
        })
        if (failure) throw failure
        names.push(...data.filter(file => file.name.endsWith('.webp')).map(file => file.name.slice(0,-5)))
        if (data.length < 100 || disposed) break
      }
      files.value = names
      const initial = referencePath.value?.split('/').pop()?.slice(0,-5)
      photo.value = [photo.value, initial].find(id => id && names.includes(id)) ?? names[0] ?? ''
    }
    if (!photo.value || disposed) return
    referencePath.value = `${props.project.id}/${photo.value}.webp`
    const result = await bucket.download(`${props.project.id}/${photo.value}.webp`)
    if (result.error) throw result.error
    if (props.revision) await results()
    if (!disposed) preview.value = URL.createObjectURL(result.data)
  } catch {
    error.value = 'Impossible de charger les photos ou les rendus. Actualisez les résultats.'
  } finally {
    loading.value = false
  }
}

async function reference() {
  const image = new Image()
  image.src = preview.value
  await image.decode()
  const ratio = Math.min(1,480/Math.max(image.width,image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1,Math.round(image.width*ratio))
  canvas.height = Math.max(1,Math.round(image.height*ratio))
  const context = canvas.getContext('2d')
  if (!context) throw new Error()
  context.drawImage(image,0,0,canvas.width,canvas.height)
  return new Promise<Blob>((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(), 'image/png'))
}

async function generate() {
  if (!canRun.value) return
  emit('generating',true)
  active.value = true
  error.value = ''
  try {
    const image = await reference()
    if (disposed || props.blocked) return
    const body = new FormData()
    body.set('project',props.project.id)
    body.set('revision',String(props.revision))
    body.set('brief',String(props.project.revision))
    body.set('photo',photo.value)
    body.set('style','scene')
    body.set('consent','yes')
    body.set('image',image,'room.png')
    const response = await props.client.functions.invoke('room-render',{body})
    if (disposed) return
    const result = response.error ? await response.error.context?.json?.().catch(() => null) : response.data
    await results()
    if (result?.code !== 'ready') error.value = errors[result?.code] ?? errors.unknown!
  } catch {
    error.value = errors.unknown!
  } finally {
    consent.value = false
    active.value = false
    emit('generating',false)
  }
}
</script>

<template>
  <section class="card my-4 min-w-0 scroll-mt-3 p-4 sm:p-6">
    <button class="flex w-full items-center justify-between text-left" :aria-expanded="expanded"
      @click="expanded = !expanded">
      <span class="heading">Propositions IA</span>
      <span class="text-sm">{{ expanded ? 'Fermer' : 'En ligne · FLUX.2' }} {{ expanded ? '−' : '+' }}</span>
    </button>
    <div v-if="expanded" class="mt-3 grid grid-cols-1 gap-4">
      <div class="rounded-2xl bg-ink p-5 text-white wrap-anywhere">
        <p class="eyebrow text-[#d9ceab]">03 · Rendu photo / FLUX.2</p>
        <h3 class="my-2 font-display text-3xl">{{ direction?.name || project.title }}</h3>
        <p class="text-sm">{{ direction?.description || project.notes || 'Le rendu suivra les couleurs et le mobilier de votre scène.' }}</p>
        <details v-if="direction" class="mt-3 text-sm">
          <summary class="cursor-pointer">Votre demande</summary>
          <p class="mt-2">{{ direction.prompt }}</p>
        </details>
      </div>
      <slot v-if="needsSave && !project.archived" />
      <p v-if="revision" class="text-sm text-muted">Rendus de la scène V{{ revision }} et du projet V{{ project.revision }}. Les images sont indicatives : vérifiez les ouvertures et le mobilier dans la vue 3D.</p>
      <div class="flex flex-wrap items-center gap-4">
        <label v-if="files.length">Photo de référence
          <select v-model="photo" :disabled="loading || !!active" @change="load()">
            <option v-for="(file,index) in files" :key="file" :value="file">Vue {{ index+1 }}</option>
          </select>
        </label>
        <img v-if="preview && !selected" :src="preview" class="max-h-64 w-full rounded-xl bg-paper object-contain sm:w-auto" alt="Photo de référence">
        <button class="underline" :disabled="loading || !!active" @click="load(true)">Actualiser les résultats</button>
      </div>
      <p v-if="!loading && !files.length && !error">Ajoutez une photo depuis Mes projets → Photos.</p>
      <div v-if="revision && selected && preview" class="grid min-w-0 gap-3">
        <div class="relative overflow-hidden rounded-2xl bg-paper focus-within:ring-2 focus-within:ring-ink">
          <img :src="selected.src" class="max-h-[60vh] w-full object-contain" alt="Rendu FLUX">
          <img :src="preview" class="absolute inset-0 size-full object-contain" :style="{clipPath:`inset(0 ${100-split}% 0 0)`}" alt="Photo de référence">
          <div class="pointer-events-none absolute inset-y-0 border-l-2 border-white shadow" :style="{left:`${split}%`}">
            <span v-if="split > 0 && split < 100" class="absolute top-1/2 grid size-10 -translate-1/2 place-items-center rounded-full bg-white text-xl text-ink shadow-lg">↔</span>
          </div>
          <input v-model.number="split" type="range" min="0" max="100" aria-label="Comparer avant et après"
            class="absolute inset-0 m-0 size-full cursor-ew-resize touch-pan-y opacity-0">
          <div class="pointer-events-none absolute inset-x-3 top-3 flex justify-between text-xs text-white">
            <span class="rounded-full bg-black/60 px-3 py-1">Avant</span><span class="rounded-full bg-black/60 px-3 py-1">Après</span>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
          <button class="underline" @click="split = split === 0 ? 100 : 0">{{ split === 0 ? 'Voir l’original' : 'Voir le rendu' }}</button>
          <span>Glissez pour comparer</span>
          <a :href="selected.src" target="_blank" rel="noopener" class="underline">Agrandir ↗</a>
        </div>
        <div v-if="images.length > 1" class="flex gap-2 overflow-x-auto py-1">
          <button v-for="(image,index) in images" :key="image.id" :aria-pressed="current === index"
            class="shrink-0 rounded-xl border-2 border-transparent p-1 aria-pressed:border-ink" @click="current = index; split = 0">
            <img :src="image.src" class="h-14 w-20 rounded-lg object-cover" :alt="`Rendu ${images.length-index}`">
          </button>
        </div>
      </div>
      <template v-if="preview && !project.archived">
        <label v-if="!needsSave" class="flex items-start gap-3">
          <input v-model="consent" type="checkbox" class="mt-1 size-5 shrink-0" :disabled="!!active">
          J’autorise l’envoi à Cloudflare de la photo réduite, de la demande et de la piste choisie ou des notes, du type de pièce, du budget, des dimensions, des couleurs et des positions du mobilier.
        </label>
        <button class="primary sm:justify-self-start" :disabled="!canRun" @click="generate">
          {{ running ? 'Création en cours…' : failed ? 'Réessayer le rendu' : selected ? 'Générer une autre image' : 'Générer le rendu photo' }}
        </button>
        <p class="text-sm text-muted">Environ 109 neurones par essai. Limite SPATIA : 24 essais par jour, tous comptes confondus.</p>
      </template>
      <p v-if="loading || running" role="status" class="rounded-xl bg-paper p-4 motion-safe:animate-pulse">{{ loading ? 'Chargement…' : active ? 'FLUX compose votre image…' : 'Rendu en cours. Actualisez les résultats dans un instant.' }}</p>
      <p v-if="error" role="alert" class="text-red-900">{{ error }}</p>
    </div>
  </section>
</template>
