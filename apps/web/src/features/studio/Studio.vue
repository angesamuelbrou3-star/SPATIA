<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Project } from '../projects/projects'
import { catalog, emptyScene, footprint, issue, place, price, proposals, type Kind, type Scene } from './scene'
import Viewport from './Viewport.vue'
import AnalysisPanel from './AnalysisPanel.vue'
import CloudRenders from './CloudRenders.vue'

const props = defineProps<{ project: Project, path?: string, client: SupabaseClient }>()
const emit = defineEmits<{ close: [] }>()
const scene = ref(emptyScene())
const viewport = ref<InstanceType<typeof Viewport>>()
const revision = ref(0)
const historyRevision = ref(1)
const rendersOpen = ref(false)
const referencePath = ref(props.path)
const selected = ref('')
const item = computed(() => scene.value.items.find(i => i.id === selected.value))
const problem = computed(() => issue(scene.value))
const cost = computed(() => price(scene.value))
const dimensions = { width: 'Largeur', depth: 'Profondeur', height: 'Hauteur' }
const busy = ref(false)
const generating = ref(false)
const loaded = ref(false)
const disabled = computed(() => !loaded.value || busy.value || generating.value || props.project.archived)
const message = ref('')
const saved = ref(JSON.stringify(scene.value))
const dirty = computed(() => saved.value !== JSON.stringify(scene.value))
const choices = computed(() => !problem.value && scene.value.confirmed && cost.value <= scene.value.budget
  ? proposals(scene.value, props.project.room) : [])
const before = ref<Scene>()

function leave() {
  return !dirty.value || confirm('Abandonner les modifications non enregistrées ?')
}
function guard(event: BeforeUnloadEvent) {
  if (dirty.value || generating.value) event.preventDefault()
}

async function load(version?: number) {
  if (busy.value || (version && !Number.isInteger(version)) || !leave()) return
  busy.value = true
  message.value = ''
  try {
    let query = props.client.from('scene_versions').select('revision,scene').eq('project_id', props.project.id)
    if (version) query = query.eq('revision', version)
    const { data, error } = await query.order('revision', {ascending:false}).limit(1)
      .maybeSingle<{revision:number, scene:Scene}>()
    if (error || (version && !data) || (data && issue(data.scene))) throw new Error()
    scene.value = data?.scene ?? emptyScene()
    if (!version) {
      revision.value = data?.revision ?? 0
      historyRevision.value = revision.value || 1
      saved.value = JSON.stringify(scene.value)
    } else {
      message.value = `Version ${version} chargée. Enregistrez pour créer une nouvelle version.`
    }
    selected.value = ''
    before.value = undefined
    loaded.value = true
  } catch {
    message.value = 'Impossible de charger cette version. Vérifiez la connexion et réessayez.'
  } finally {
    busy.value = false
  }
}

async function save() {
  if (disabled.value || problem.value) return
  busy.value = true
  const next = revision.value + 1
  const snapshot = JSON.stringify(scene.value)
  try {
    const { error } = await props.client.from('scene_versions').insert({
      project_id: props.project.id, revision: next, scene: JSON.parse(snapshot),
    })
    if (error) {
      message.value = error.code === '23505' ? 'Une version plus récente existe. Rechargez le projet avant de poursuivre.'
        : 'Enregistrement impossible. Vérifiez les droits et la connexion.'
      return
    }
    saved.value = snapshot
    revision.value = historyRevision.value = next
    message.value = `Version ${next} enregistrée.`
  } finally {
    busy.value = false
  }
}

function add(kind: Kind, existing = false) {
  if (problem.value || disabled.value) return
  const object = place(scene.value, kind, existing)
  if (!object) {
    message.value = 'Aucun emplacement libre trouvé. Réorganisez le mobilier ou vérifiez les dimensions.'
    return
  }
  scene.value.items.push(object)
  selected.value = object.id
  message.value = `${catalog[kind][0]} ajouté. Ajustez ses dimensions et sa position.`
}
function removeSelected() {
  if (disabled.value || !item.value) return
  const removed = item.value
  scene.value.items = scene.value.items.filter(obj => obj.id !== removed.id)
  selected.value = ''
  message.value = `${catalog[removed.kind][0]} retiré de la scène.`
}

function apply(next: Scene) {
  before.value = JSON.parse(JSON.stringify(scene.value))
  scene.value = next
  selected.value = ''
  message.value = 'Variante appliquée au brouillon.'
}
onMounted(() => {
  window.addEventListener('beforeunload', guard)
  void load()
})
onUnmounted(() => window.removeEventListener('beforeunload', guard))
</script>

<template>
  <main class="wrap pb-16">
    <div class="flex flex-wrap items-center justify-between gap-3 border-y border-line py-3">
      <button :disabled="busy || generating" @click="leave() && emit('close')">← Mes projets</button>
      <span class="eyebrow">Studio 3D · {{ project.room }}</span>
      <button class="primary" :disabled="disabled || !!problem || (!dirty && revision > 0)" @click="save">Enregistrer la scène</button>
    </div>
    <h1 class="mt-5 text-4xl wrap-anywhere">{{ project.title }}</h1>
    <p class="mt-2 whitespace-pre-wrap wrap-anywhere text-muted">{{ project.notes }}</p>
    <div class="my-3 flex flex-wrap items-center gap-4 text-sm">
      <span>{{ project.archived ? 'Lecture seule' : dirty ? 'Modifications non enregistrées' : revision ? `Version ${revision}` : 'Brouillon' }}</span>
      <button class="underline" :disabled="busy || generating" @click="load()">Recharger</button>
      <template v-if="revision">
        <label>Version <input v-model.number="historyRevision" class="inline w-20 p-2" type="number" min="1" :max="revision"></label>
        <button :disabled="busy || generating || !Number.isInteger(historyRevision) || historyRevision < 1 || historyRevision > revision"
          class="underline" @click="load(historyRevision)">Charger la version</button>
      </template>
    </div>
    <p role="status">{{ busy ? 'Synchronisation…' : message }}</p>
    <CloudRenders v-if="loaded" :key="revision" :client="client" :project="project" :revision="revision"
      v-model:expanded="rendersOpen" v-model:reference-path="referencePath"
      :blocked="busy || dirty || !scene.confirmed || !!problem || cost > scene.budget"
      @generating="generating = $event">
      <div v-if="!project.archived" class="grid gap-3 rounded-lg bg-paper p-4 text-sm">
        <p v-if="problem" class="text-red-900">{{ problem }}. Corrigez la scène dans le studio.</p>
        <p v-else-if="cost > scene.budget" class="text-red-900">
          Mobilier : {{ cost }} € pour {{ scene.budget }} € de budget.
          <a href="#studio-budget" class="underline">Ajuster le budget</a> ou retirer des meubles.
        </p>
        <template v-else>
          <label class="flex items-center gap-3">
            <input v-model="scene.confirmed" class="mt-0 size-5 shrink-0" type="checkbox" :disabled="disabled">
            Je confirme les dimensions de la pièce : {{ scene.width }} × {{ scene.depth }} × {{ scene.height }} m (largeur, profondeur, hauteur).
          </label>
          <a href="#studio-width" class="justify-self-start underline">Modifier les dimensions</a>
          <button class="primary justify-self-start" :disabled="disabled || !scene.confirmed" @click="save">
            Enregistrer la scène pour générer
          </button>
        </template>
      </div>
    </CloudRenders>
    <AnalysisPanel v-if="path" :path="path" :client="client" :disabled="disabled || !!problem" @add="add($event,true)" />
    <div v-if="loaded" class="mt-4 grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
      <div class="min-w-0 lg:sticky lg:top-3">
        <Viewport ref="viewport" :scene="scene" :selected="selected" @select="selected = $event" />
        <div class="flex flex-wrap items-center gap-4 py-2 text-sm">
          <button v-if="item && !project.archived" class="rounded-lg border border-red-800 px-3 text-red-900"
            :disabled="disabled" @click="removeSelected">Retirer : {{ catalog[item.kind][0] }}</button>
          <button class="underline" @click="viewport?.reset()">Recentrer</button>
          <button class="underline" :disabled="!!problem || viewport?.failed" @click="viewport?.exportPng()">Exporter PNG</button>
          <button class="underline" :disabled="!!problem || viewport?.failed" @click="viewport?.exportGlb()">Exporter GLB</button>
          <span class="text-muted">Glisser pour tourner · Zoom à deux doigts ou à la molette</span>
        </div>
        <p v-if="problem" role="alert" class="text-red-900">{{ problem }}. Corrigez avant de sauvegarder.</p>
        <p v-if="!scene.confirmed" class="text-sm text-amber-900">Dimensions d’exemple, non mesurées. Saisissez vos relevés avant de comparer les variantes.</p>
      </div>
      <fieldset :disabled="disabled" class="card grid min-w-0 gap-4 p-5">
        <h2>Pièce en mètres</h2>
        <div class="grid grid-cols-3 gap-2">
          <label v-for="(label,key) in dimensions" :key="key" class="text-xs">{{ label }}
            <input :id="`studio-${key}`" v-model.number="scene[key]" type="number" min=".1" max="30" step=".05" class="p-2" @input="scene.confirmed = false">
          </label>
        </div>
        <label class="flex items-center gap-2"><input v-model="scene.confirmed" class="mt-0 size-5" type="checkbox">J’ai vérifié les dimensions</label>
        <div class="flex gap-5">
          <label>Murs <input v-model="scene.wall" class="h-9 w-16 p-1" type="color"></label>
          <label>Sol <input v-model="scene.floor" class="h-9 w-16 p-1" type="color"></label>
        </div>
        <h2>Mobilier</h2>
        <div class="grid grid-cols-2 gap-2">
          <button v-for="(entry,key) in catalog" :key="key" class="rounded-md border border-line text-sm hover:bg-paper"
            :disabled="!!problem" @click="add(key)">+ {{ entry[0] }}</button>
        </div>
        <label v-if="scene.items.length">Objet sélectionné
          <select v-model="selected">
            <option value="">Sélectionner</option>
            <option v-for="(obj,n) in scene.items" :value="obj.id" :key="obj.id">{{ n+1 }} · {{ catalog[obj.kind][0] }}</option>
          </select>
        </label>
        <template v-if="item">
          <div class="grid grid-cols-3 gap-2">
            <label v-for="(label,key) in dimensions" :key="key" class="text-xs">{{ label }}
              <input v-model.number="item[key]" type="number" step=".05" min=".1" max="30" class="p-2">
            </label>
            <label>Centre X<input v-model.number="item.x" type="number" step=".05" class="p-2"></label>
            <label>Centre Z<input v-model.number="item.z" type="number" step=".05" class="p-2"></label>
            <label>Teinte<input v-model="item.color" class="h-10 p-1" type="color"></label>
          </div>
          <p class="text-xs text-muted">Positions en mètres depuis le coin arrière gauche. X vers la droite, Z vers vous.</p>
          <label class="flex items-center gap-2"><input v-model="item.existing" type="checkbox" class="mt-0 size-5">Déjà en ma possession</label>
          <div class="flex justify-between">
            <button class="underline" @click="item.turn = (item.turn+1)%4">Pivoter de 90°</button>
            <button class="text-red-900" @click="removeSelected">Retirer</button>
          </div>
        </template>
      </fieldset>
    </div>
    <section v-if="loaded && !project.archived" class="mt-8">
      <h2>Trois pistes d’aménagement</h2>
      <p class="my-3 text-sm text-muted">Variantes calculées par règles, sans rendu photo ni interprétation des notes. Les meubles en place sont conservés. Prix illustratifs en euros, hors travaux et livraison. Vérifiez les ouvertures et le passage sur place.</p>
      <label>Budget mobilier (€)<input id="studio-budget" v-model.number="scene.budget" :disabled="disabled" type="number" min="0" class="max-w-48"></label>
      <p class="my-3">Mobilier à acheter : {{ cost }} € {{ cost > scene.budget ? '· Budget dépassé' : '' }}</p>
      <button v-if="before" class="underline" :disabled="disabled" @click="scene = before; before = undefined; selected = ''; message = ''">Annuler la variante et ses modifications</button>
      <div class="grid gap-4 md:grid-cols-3">
        <article v-for="choice in choices" :key="choice.name" class="card flex flex-col gap-3 p-5">
          <svg class="h-40 w-full rounded-md border-8" :style="{borderColor:choice.scene.wall}"
            :viewBox="`0 0 ${scene.width} ${scene.depth}`" role="img" :aria-label="`Plan : ${choice.name}`">
            <rect :width="scene.width" :height="scene.depth" :fill="choice.scene.floor"/>
            <rect v-for="obj in choice.scene.items" :key="obj.id" :fill="obj.color" stroke="#20372f" stroke-width=".02"
              :x="obj.x-footprint(obj)[0]/2" :y="obj.z-footprint(obj)[1]/2"
              :width="footprint(obj)[0]" :height="footprint(obj)[1]">
              <title>{{ catalog[obj.kind][0] }}</title>
            </rect>
          </svg>
          <h3 class="font-display text-2xl">{{ choice.name }} · {{ price(choice.scene) }} €</h3>
          <p>{{ choice.description }}</p>
          <p class="text-sm">Ajouts : {{ choice.scene.items.slice(scene.items.length).map(i => catalog[i.kind][0]).join(', ') || 'couleurs uniquement' }}</p>
          <p v-if="choice.skipped.length" class="text-sm">Hors budget ou sans place : {{ choice.skipped.join(', ') }}</p>
          <button class="primary mt-auto" :disabled="disabled" @click="apply(choice.scene)">Appliquer en 3D</button>
        </article>
      </div>
    </section>
  </main>
</template>
