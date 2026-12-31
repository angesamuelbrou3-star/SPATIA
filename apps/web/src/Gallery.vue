<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, reactive, ref } from 'vue'
import type { SupabaseClient } from '@supabase/supabase-js'
import { rooms, localProjects, type Draft, type Project } from './features/projects/projects'
import { useCloud } from './features/projects/cloud'
import ProjectHistory from './features/projects/ProjectHistory.vue'
import ProjectPhotos from './features/photos/ProjectPhotos.vue'

const photos = ref<Project>()
const Studio = defineAsyncComponent(() => import('./features/studio/Studio.vue'))
const studio = ref<{ project: Project, path?: string, plan: boolean }>()
function openStudio(project: Project, path?: string, plan = false) {
  photos.value = undefined
  studio.value = { project, path, plan }
  window.scrollTo(0, 0)
}
const props = defineProps<{ userId: string, client: SupabaseClient, start?: boolean }>()
const store = useCloud(props.client, props.userId)
const local = ref(localProjects.read())
const editing = ref(false)
const archived = ref(false)
const visible = computed(() => store.items.filter(item => item.archived === archived.value))
const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' })
const modal = ref<HTMLDialogElement>()
const selected = ref<Project>()
const draft = reactive<Draft>({ title: '', room: 'Salon', notes: '' })
const notice = ref('')

function openProject(project?: Project) {
  store.error = ''
  selected.value = project
  draft.title = project?.title ?? ''
  draft.room = project?.room ?? 'Salon'
  draft.notes = project?.notes ?? ''
  editing.value = true
  modal.value?.showModal()
}

async function submit(plan = false) {
  if (!await store.save(draft, selected.value, selected.value?.archived)) return
  archived.value = selected.value?.archived ?? false
  notice.value = `« ${draft.title.trim()} » enregistré dans votre compte.`
  modal.value?.close()
  const project = store.items[0]
  if (plan && project) openStudio(project, undefined, true)
}

async function toggleArchive(project: Project) {
  if (await store.save(project, project, !project.archived)) {
    notice.value = `« ${project.title} » ${project.archived ? 'restauré' : 'archivé'}.`
  }
}

async function importLocal() {
  for (const project of [...local.value].reverse()) {
    if (!await store.save(project)) return
    localProjects.remove(project.id)
    local.value = local.value.filter(item => item.id !== project.id)
    if (project.archived && !await store.save(project, store.items[0], true)) return
  }
  notice.value = 'Vos projets sont maintenant dans votre compte.'
}

onMounted(() => { if (props.start) openProject() })
</script>

<template>
  <Studio v-if="studio" v-bind="studio" :client="client" @close="studio = undefined" />
  <main v-else class="wrap pb-16">
    <section class="hero grid md:grid-cols-2">
      <div class="flex flex-col items-start justify-center p-7 lg:p-14">
        <p class="eyebrow">Atelier d’intérieur</p>
        <h1 class="my-5">Mes projets</h1>
        <p class="max-w-sm text-muted">Écrivez ou dictez vos envies. Qwen propose des plans sans modélisation préalable, avec ou sans photo.</p>
        <button class="primary mt-7" :disabled="store.unavailable || store.busy" @click="openProject()">
          <span aria-hidden="true" class="text-xl">+</span> Nouveau projet
        </button>
      </div>
      <img class="h-full max-h-[420px] w-full object-cover" src="/atelier.svg" alt="">
    </section>
    <aside v-if="local.length && !store.unavailable" class="card mt-6 flex flex-wrap items-center justify-between gap-4 p-5">
      <p class="text-sm">{{ local.length }} projet{{ local.length > 1 ? 's' : '' }} sans compte sur cet appareil.</p>
      <button class="primary" :disabled="store.busy" @click="importLocal">Ajouter à mon compte</button>
    </aside>
    <section class="mt-9" aria-label="Galerie de projets">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-line">
        <div class="flex gap-6">
          <button v-for="tab in [false, true]" :key="String(tab)" class="tab"
            :aria-pressed="archived === tab" @click="archived = tab; notice = ''">
            {{ tab ? 'Archives' : 'En cours' }}
            <span class="ml-1 text-muted">{{ store.items.filter(p => p.archived === tab).length }}</span>
          </button>
        </div>
        <button :disabled="store.busy" @click="store.load()">Actualiser</button>
      </div>
      <p role="status" class="wrap-anywhere text-sm text-muted not-empty:mt-4">{{ notice }}</p>
      <p v-if="store.busy" role="status">Synchronisation…</p>
      <div v-if="store.error && !editing" role="alert" class="mt-5 text-red-900">
        {{ store.error }} <button class="underline" @click="store.load()">Réessayer</button>
      </div>
      <template v-if="!store.unavailable">
        <div v-if="!visible.length" class="flex items-center gap-5 py-9">
          <svg aria-hidden="true" class="shrink-0 text-muted" width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor">
            <path d="M3 4h41v40H3V4Zm0 16h15V4m0 40V30m0-6v-4m13-16v15h13M18 30a9 9 0 0 1 9 9h-9"/>
          </svg>
          <div>
            <h2>{{ archived ? 'Aucun projet archivé' : 'Aucun projet en cours' }}</h2>
            <p class="mt-1 text-sm text-muted">{{ archived ? 'Les projets archivés pourront être restaurés ici.' : 'Vos projets apparaîtront ici dès leur création.' }}</p>
          </div>
        </div>
        <div v-else class="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <article v-for="project in visible" :key="project.id" class="card flex min-w-0 flex-col">
            <button class="flex-1 p-6 text-left" :disabled="store.busy" @click="openProject(project)">
              <span class="eyebrow flex justify-between">{{ project.room }}<span aria-hidden="true">↗</span></span>
              <span class="heading mt-7 block wrap-anywhere">{{ project.title }}</span>
              <span class="mt-2 line-clamp-3 wrap-anywhere text-sm text-muted">{{ project.notes }}</span>
            </button>
            <div class="mx-6 mb-3 flex flex-wrap gap-2">
              <button v-if="!project.archived" class="primary" :disabled="store.busy"
                @click="openStudio(project, undefined, true)">Décrire mon projet</button>
              <button class="rounded-full bg-ink px-4 font-medium text-white"
                :disabled="store.busy" @click="photos = project">Photos</button>
              <button class="rounded-full border border-ink px-4" :disabled="store.busy" @click="openStudio(project)">Studio 3D</button>
            </div>
            <div class="mx-6 flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-sm">
              <span class="text-muted">{{ date.format(project.updated) }}</span>
              <button :disabled="store.busy" class="underline underline-offset-4" @click="toggleArchive(project)">{{ archived ? 'Restaurer' : 'Archiver' }}</button>
            </div>
          </article>
        </div>
      </template>
    </section>
  </main>
  <ProjectPhotos v-if="photos" :project="photos" :client="client" @close="photos = undefined"
    @plan="path => photos && openStudio(photos, path, true)"
    @analyze="path => photos && openStudio(photos, path)" />
  <dialog ref="modal" aria-labelledby="dialog-title" @cancel="store.busy && $event.preventDefault()" @close="editing = false; if (!store.unavailable) store.error = ''">
    <form class="grid gap-5 p-6 sm:p-9" @submit.prevent="submit()">
      <h2 id="dialog-title">{{ selected ? (archived ? 'Projet archivé' : 'Modifier le projet') : 'Nouveau projet' }}</h2>
      <fieldset class="grid min-w-0 gap-5" :disabled="store.busy || !!selected?.archived">
      <label>Nom du projet
        <input v-model="draft.title" autofocus required maxlength="80" placeholder="Ex. Appartement des Lilas">
      </label>
      <label>Pièce
        <select v-model="draft.room"><option v-for="room in rooms" :key="room">{{ room }}</option></select>
      </label>
      <label>Notes (facultatif)
        <textarea v-model="draft.notes" maxlength="1500" rows="3" placeholder="Ambiance, meubles à conserver, besoins…"></textarea>
      </label>
      </fieldset>
      <ProjectHistory v-if="editing && selected" :id="selected.id" />
      <p v-if="store.error" role="alert" class="text-red-900">{{ store.error }}</p>
      <button v-if="!selected" type="button" class="primary" :disabled="store.busy || !draft.title.trim()"
        @click="submit(true)">Créer et décrire mon projet</button>
      <div class="flex flex-wrap justify-end gap-5">
        <button type="button" :disabled="store.busy" @click="modal?.close()">Fermer</button>
        <button v-if="!selected?.archived" class="primary" :disabled="store.busy || store.unavailable || !draft.title.trim()">Enregistrer</button>
      </div>
    </form>
  </dialog>
</template>
