<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Project } from '../projects/projects'
import { catalog, price, type Scene } from './scene'
import PlanPreview from './PlanPreview.vue'
import { arrange, type Design, type Plan } from './planner'
import Dictation from './Dictation.vue'

const props = defineProps<{ project: Project, client: SupabaseClient, scene: Scene, disabled: boolean, initialPhoto?: string }>()
const emit = defineEmits<{ apply: [scene: Scene, render: boolean], pending: [value: boolean], close: [] }>()
const prompt = ref(props.project.notes)
const count = ref(1)
const reference = ref<Plan>()
const alternatives = ref<string[]>([])
const requestField = ref<HTMLTextAreaElement>()
const consent = ref(false)
const recording = ref(false)
const pending = ref(false)
const error = ref('')
const photos = ref<string[]>([])
const photo = ref(props.initialPhoto?.split('/').pop() ?? '')
const image = ref('')
const history = ref<{prompt:string, result:Design, created_at:string, photo?:string | null}[]>([])
const submittedPhoto = ref<string>()
const design = ref<Design>()
const submitted = ref('')
const choices = computed(() => design.value?.plans.map(plan => arrange(props.scene,plan,design.value!.budget)) ?? [])
const messages: Record<string,string> = {
  auth: 'Reconnectez-vous pour continuer.',
  quota: 'Une demande est en cours ou le quota est atteint. Réessayez plus tard.',
  credentials: 'Vérifiez les autorisations Workers AI dans Cloudflare.',
  missing: 'Projet ou photo indisponible. Actualisez la galerie.',
  format: 'Qwen n’a pas fourni les plans demandés. Précisez votre demande ou réduisez le nombre de plans.',
  storage: 'La sauvegarde du résultat a échoué.',
  timeout: 'Qwen a mis trop de temps à répondre.',
  input: 'Demande ou photo trop volumineuse. Simplifiez la description.',
}
watch([prompt,photo,count,reference,alternatives,() => props.scene], () => { consent.value = false }, {deep:true})

function followUp(plan?: Plan) {
  reference.value = plan
  alternatives.value = plan ? [] : design.value!.plans.map(p => p.name)
  prompt.value = submitted.value
  if (plan) count.value = 1
  consent.value = false
  requestField.value?.focus()
}

function resetContext() {
  reference.value = undefined
  alternatives.value = []
}
onMounted(async () => {
  const [files, previous] = await Promise.all([
    props.client.storage.from('room-photos').list(props.project.id,{limit:100,sortBy:{column:'created_at',order:'desc'}}),
    props.client.from('design_plans').select('prompt,result,created_at,photo').eq('project_id',props.project.id)
      .eq('state','ready').order('created_at',{ascending:false}).limit(10).returns<typeof history.value>(),
  ])
  photos.value = files.data?.map(file => file.name).filter(name => name.endsWith('.webp')) ?? []
  if (photo.value) {
    if (!photos.value.includes(photo.value)) photos.value.unshift(photo.value)
    await selectPhoto()
  }
  history.value.push(...(previous.data ?? []))
  if (files.error || previous.error) error.value = 'Photos ou historique indisponibles. La demande par texte reste possible.'
})

async function selectPhoto() {
  const file = photo.value
  image.value = error.value = ''
  if (!file) return
  try {
    const result = await props.client.storage.from('room-photos').download(`${props.project.id}/${file}`)
    if (result.error) throw result.error
    const bitmap = await createImageBitmap(result.data)
    try {
      if (file !== photo.value) return
      const scale = Math.min(1,640/Math.max(bitmap.width,bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1,Math.round(bitmap.width*scale))
      canvas.height = Math.max(1,Math.round(bitmap.height*scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error()
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
      image.value = canvas.toDataURL('image/jpeg',.8)
    } finally {
      bitmap.close()
    }
  } catch {
    if (photo.value === file) error.value = 'Photo illisible. Sélectionnez une autre vue ou continuez sans photo.'
  }
}

function choose(scene: Scene, plan: Plan, render: boolean) {
  const direction = { name:plan.name, description:plan.description, prompt:submitted.value, photo:submittedPhoto.value }
  emit('apply', { ...scene, direction }, render)
}

async function generate() {
  if (props.disabled || pending.value || recording.value || !prompt.value.trim() || !consent.value || (photo.value && !image.value)) return
  pending.value = true
  emit('pending',true)
  error.value = ''
  const { width, depth, height, confirmed, budget, items } = props.scene
  try {
    const response = await props.client.functions.invoke('room-plan',{body:{
      project:props.project.id, prompt:prompt.value.trim(), consent:true, count:count.value,
      photo:photo.value || undefined, image:image.value || undefined,
      context:JSON.stringify({ width, depth, height, confirmed, budget, committed:price(props.scene),
        refine:reference.value, avoid:alternatives.value,
        furniture:items.map(i => [i.kind,i.x,i.z,i.width,i.depth,i.turn]) }),
    }})
    if (response.error) {
      const detail = await response.error.context?.json?.()
      error.value = messages[detail?.code] ?? 'Qwen est indisponible. Réessayez plus tard.'
      return
    }
    if (response.data?.result?.plans?.length !== count.value) {
      error.value = messages.format!
      return
    }
    resetContext()
    design.value = response.data.result
    submitted.value = prompt.value.trim()
    submittedPhoto.value = photo.value || undefined
    history.value.unshift({prompt:submitted.value,photo:submittedPhoto.value,result:response.data.result,created_at:new Date().toISOString()})
  } catch {
    error.value = 'Connexion impossible. Vérifiez votre réseau.'
  } finally {
    pending.value = consent.value = false
    emit('pending',false)
  }
}
</script>

<template>
  <section class="card my-4 grid grid-cols-1 gap-4 overflow-hidden p-4 sm:p-6">
    <p class="eyebrow text-muted">01 · Votre intention</p>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2>Décrire mon projet · Qwen 3.8</h2>
      <button :disabled="pending" class="underline" @click="emit('close')">Fermer le conseiller</button>
    </div>
    <p>Décrivez les usages, le style, les meubles à conserver et votre budget. Aucune modélisation préalable nécessaire.</p>
    <fieldset class="grid min-w-0 gap-4" :disabled="pending || disabled">
      <div v-if="reference || alternatives.length" class="rounded-lg bg-paper p-3">
        <p>{{ reference ? `Affiner « ${reference.name} » : précisez les changements souhaités.` : `Explorer d’autres idées que : ${alternatives.join(', ')}.` }}</p>
        <button class="underline" @click="resetContext">Sans référence</button>
      </div>
      <label>Votre demande
        <textarea ref="requestField" v-model="prompt" maxlength="1500" rows="3" placeholder="Un bureau lumineux pour deux, du bois clair et des rangements pour 800 €…"></textarea>
      </label>
      <Dictation v-model="prompt" v-model:recording="recording" />
      <label class="max-w-xs">Nombre de plans
        <select v-model="count">
          <option v-for="n in 5" :key="n" :value="n">{{ n }}</option>
        </select>
      </label>
      <p class="text-sm">Plafond mobilier : {{ scene.budget }} € · {{ price(scene) }} € déjà prévus. Modifiable dans « Budget de la scène ».</p>
      <label v-if="photos.length" class="max-w-xs">Photo du projet (facultatif)
        <select v-model="photo" @change="selectPhoto">
          <option value="">Sans photo</option>
          <option v-for="(file,index) in photos" :key="file" :value="file">Vue {{ index+1 }}</option>
        </select>
      </label>
      <img v-if="image" :src="image" alt="Vue à envoyer à Qwen" class="max-h-44 rounded-lg">
      <label class="flex items-start gap-3">
        <input v-model="consent" type="checkbox" class="mt-1 size-5 shrink-0" :disabled="recording">
        J’accepte d’envoyer le texte, la pièce, le budget, les dimensions, le mobilier, la référence et la photo éventuelles à Cloudflare et de conserver ma demande dans ce projet.
      </label>
      <button class="primary justify-self-start" :disabled="!consent || recording || !prompt.trim() || (!!photo && !image)" @click="generate">
        {{ pending ? 'Conception en cours…' : `Créer ${count} plan${count > 1 ? 's' : ''} avec Qwen` }}
      </button>
      <p class="text-sm text-muted">6 demandes par jour pour SPATIA, sur le quota partagé Cloudflare.</p>
      <details v-if="history.length">
        <summary class="cursor-pointer">Mes dernières demandes</summary>
        <button v-for="row in history" :key="row.created_at" class="block text-left underline wrap-anywhere"
          :disabled="recording" @click="resetContext(); design = row.result; submitted = row.prompt; submittedPhoto = row.photo || undefined; count = row.result.plans.length">{{ row.prompt }}</button>
      </details>
    </fieldset>
    <p v-if="error" role="alert" class="text-red-900">{{ error }}</p>
    <template v-if="design">
      <p class="eyebrow text-muted">02 · Choisir une piste</p>
      <p class="wrap-anywhere">Résultats pour « {{ submitted }} » · Budget : {{ choices[0]?.scene.budget }} €</p>
      <button class="justify-self-start underline" :disabled="disabled || pending || recording" @click="followUp()">Demander d’autres variantes</button>
      <p class="text-sm text-muted">Plans adaptés à la scène actuelle, mobilier en place conservé. Prix indicatifs. {{ scene.confirmed ? '' : 'Dimensions provisoires à vérifier sur place.' }}</p>
      <div class="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-3 md:grid md:grid-cols-2" :class="{ 'lg:grid-cols-3': choices.length > 2 }">
        <article v-for="(choice,index) in choices" :key="choice.plan.name" class="flex min-w-0 shrink-0 snap-start flex-col gap-3 rounded-2xl bg-paper p-4 wrap-anywhere"
          :class="choices.length === 1 ? 'basis-full md:col-span-2' : 'basis-[90%]'">
          <div class="flex items-center justify-between">
            <span class="eyebrow text-muted">Piste {{ index+1 }} / {{ choices.length }}</span>
            <div class="flex max-w-1/2 flex-wrap -space-x-1" aria-hidden="true">
              <span v-for="color in new Set([choice.scene.wall,choice.scene.floor,...choice.scene.items.map(i => i.color)])"
                :key="color" class="size-5 rounded-full ring-2 ring-white" :style="{backgroundColor:color}"></span>
            </div>
          </div>
          <h3 class="font-display text-xl">{{ choice.plan.name }} · {{ choice.total }} €</h3>
          <PlanPreview :scene="choice.scene" :name="choice.plan.name" :wide="choices.length === 1" />
          <button class="primary" :disabled="disabled || pending || recording || choice.total > choice.scene.budget" @click="choose(choice.scene,choice.plan,true)">Préparer le rendu photo · FLUX.2</button>
          <button class="rounded-full border border-line" :disabled="disabled || pending || recording || choice.total > choice.scene.budget" @click="choose(choice.scene,choice.plan,false)">Ouvrir en 3D</button>
          <p>{{ choice.plan.description }}</p>
          <p class="text-sm">Ajouts : {{ choice.scene.items.slice(scene.items.length).map(i => catalog[i.kind][0]).join(', ') || 'couleurs uniquement' }}</p>
          <p v-if="choice.skipped.length" class="text-sm">Sans place ou hors budget : {{ choice.skipped.join(', ') }}</p>
          <p v-if="choice.total > choice.scene.budget">Le mobilier en place dépasse déjà le budget.</p>
          <button class="mt-auto underline" :disabled="disabled || pending || recording" @click="followUp(choice.plan)">Affiner cette piste</button>
        </article>
      </div>
    </template>
  </section>
</template>
