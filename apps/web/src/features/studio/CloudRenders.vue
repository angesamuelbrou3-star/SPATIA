<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Project } from '../projects/projects'

const props = defineProps<{
  client: SupabaseClient
  project: Project
  revision: number
  blocked: boolean
}>()
const emit = defineEmits<{ generating: [value: boolean] }>()
const styles = { linen: 'Lin naturel', garden: 'Jardin intérieur', clay: 'Terre cuite' }
type Style = keyof typeof styles
type Render = { id: string, style: Style, state: 'running' | 'failed' | 'ready', failure: string | null, src?: string }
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
const active = ref<Style>()
const error = ref('')
const files = ref<string[]>([])
const photo = ref('')
const preview = ref('')
const renders = ref<Partial<Record<Style,Render>>>({})
const canRun = computed(() => !props.blocked && !props.project.archived && !!props.revision &&
  !!preview.value && consent.value && !loading.value && !active.value)
const pending = computed(() => (Object.keys(styles) as Style[]).filter(style => !renders.value[style]))
const needsSave = computed(() => props.blocked || !props.revision)
const hasActions = computed(() => !props.project.archived && (pending.value.length > 0 ||
  Object.values(renders.value).some(row => row?.state === 'failed')))
let disposed = false

watch(expanded, open => {
  if (open && !preview.value) void load(true)
}, { immediate: true })
watch(needsSave, value => {
  if (value) consent.value = false
})

function clear() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
  for (const row of Object.values(renders.value)) if (row?.src) URL.revokeObjectURL(row.src)
  renders.value = {}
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
  const seen = new Set<Style>()
  for (const row of data) {
    if (disposed || seen.has(row.style)) continue
    seen.add(row.style)
    const previous = renders.value[row.style]
    if (row.state === 'ready') {
      if (previous?.id === row.id && previous.src) continue
      const result = await props.client.storage.from('ai-renders').download(`${props.project.id}/${row.id}`)
      if (disposed) return
      if (result.error) throw result.error
      row.src = URL.createObjectURL(result.data)
    }
    if (previous?.src) URL.revokeObjectURL(previous.src)
    renders.value[row.style] = row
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

async function generate(slots: Style[]) {
  if (!canRun.value || !slots.length) return
  emit('generating',true)
  active.value = slots[0]
  error.value = ''
  try {
    const image = await reference()
    for (const style of slots) {
      if (disposed || props.blocked) break
      active.value = style
      const body = new FormData()
      body.set('project',props.project.id)
      body.set('revision',String(props.revision))
      body.set('brief',String(props.project.revision))
      body.set('photo',photo.value)
      body.set('style',style)
      body.set('consent','yes')
      body.set('image',image,'room.png')
      const response = await props.client.functions.invoke('room-render',{body})
      if (disposed) return
      const result = response.error ? await response.error.context?.json?.().catch(() => null) : response.data
      await results()
      if (result?.code !== 'ready') {
        error.value = errors[result?.code] ?? errors.unknown!
        break
      }
    }
  } catch {
    error.value = errors.unknown!
  } finally {
    consent.value = false
    active.value = undefined
    emit('generating',false)
  }
}
</script>

<template>
  <section class="card my-4 p-5">
    <button class="flex w-full items-center justify-between text-left" :aria-expanded="expanded"
      @click="expanded = !expanded">
      <span class="heading">Propositions IA</span>
      <span class="text-sm">{{ expanded ? 'Fermer' : 'En ligne · FLUX.2' }} {{ expanded ? '−' : '+' }}</span>
    </button>
    <div v-if="expanded" class="mt-3 grid gap-4">
      <slot v-if="needsSave && !project.archived" />
      <p v-if="revision" class="text-sm text-muted">Rendus de la scène V{{ revision }} et du projet V{{ project.revision }}. Les images sont indicatives : vérifiez les ouvertures et le mobilier dans la vue 3D.</p>
      <div class="flex flex-wrap items-center gap-4">
        <label v-if="files.length">Photo de référence
          <select v-model="photo" :disabled="loading || !!active" @change="load()">
            <option v-for="(file,index) in files" :key="file" :value="file">Vue {{ index+1 }}</option>
          </select>
        </label>
        <img v-if="preview" :src="preview" class="max-h-44 max-w-full rounded-lg" alt="Photo de référence">
        <button class="underline" :disabled="loading || !!active" @click="load(true)">Actualiser les résultats</button>
      </div>
      <p v-if="!loading && !files.length && !error">Ajoutez une photo depuis Mes projets → Photos.</p>
      <template v-if="preview && hasActions">
        <label v-if="!needsSave" class="flex items-start gap-3">
          <input v-model="consent" type="checkbox" class="mt-1 size-5 shrink-0" :disabled="!!active">
          J’autorise l’envoi à Cloudflare de la photo réduite, des notes, du type de pièce, du budget, des dimensions et des positions du mobilier pour ces rendus.
        </label>
        <button v-if="pending.length" class="primary justify-self-start" :disabled="!canRun" @click="generate(pending)">
          Générer {{ pending.length }} {{ pending.length === 1 ? 'image' : 'images' }}
        </button>
        <p class="text-sm text-muted">Environ 109 neurones par essai. Limite SPATIA : 24 essais par jour, tous comptes confondus.</p>
      </template>
      <p role="status">{{ loading ? 'Chargement…' : active ? `Création en cours : ${styles[active]}…` : '' }}</p>
      <p v-if="error" role="alert" class="text-red-900">{{ error }}</p>
      <div v-if="preview && (revision || !project.archived)" class="grid gap-4 md:grid-cols-3">
        <article v-for="(name,key) in styles" :key="key" class="grid content-start gap-2">
          <h3 class="font-display text-xl">{{ name }}</h3>
          <a v-if="renders[key]?.src" :href="renders[key]?.src" target="_blank" rel="noopener">
            <img class="w-full rounded-lg" :src="renders[key]?.src" :alt="name">
          </a>
          <p v-else-if="active === key || renders[key]?.state === 'running'">En cours…</p>
          <p v-else-if="renders[key]?.state === 'failed'">{{ errors[renders[key]?.failure ?? ''] ?? errors.unknown }}</p>
          <button v-if="!project.archived && !renders[key]?.src && renders[key]?.state !== 'running'"
            class="underline" :disabled="!canRun" @click="generate([key])">
            {{ renders[key] ? 'Réessayer' : 'Générer' }} · {{ name }}
          </button>
        </article>
      </div>
    </div>
  </section>
</template>
