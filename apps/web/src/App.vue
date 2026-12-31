<script setup lang="ts">
import { onUnmounted, ref, shallowRef } from 'vue'
import type { User } from '@supabase/supabase-js'
import { supabase } from './supabase'
import Gallery from './Gallery.vue'

const user = shallowRef<User | null>(null)
const ready = ref(!supabase)
const dialog = ref<HTMLDialogElement>()
const signup = ref(false)
const email = ref('')
const password = ref('')
const name = ref('')
const message = ref('')
const busy = ref(false)
const starting = ref(false)
const steps = [
  ['Racontez', 'Écrivez ou dictez vos envies, avec ou sans photo de la pièce.'],
  ['Explorez', 'Comparez des plans d’aménagement et modifiez-les en 3D.'],
  ['Visualisez', 'Obtenez une image de votre futur intérieur.'],
]

const subscription = supabase?.auth.onAuthStateChange((_, session) => {
  if (session?.user.id !== user.value?.id) {
    dialog.value?.close()
    message.value = ''
    password.value = ''
  }
  user.value = session?.user ?? null
  ready.value = true
})
onUnmounted(() => subscription?.data.subscription.unsubscribe())

function openAccount(start = false) {
  starting.value = start
  signup.value = start
  email.value = ''
  name.value = user.value?.user_metadata.display_name ?? ''
  message.value = ''
  dialog.value?.showModal()
}

async function submit() {
  if (!supabase || busy.value) return
  busy.value = true
  message.value = ''
  try {
    const data = { display_name: name.value.trim() }
    const credentials = { email: email.value.trim(), password: password.value }
    if (user.value) {
      const { error } = await supabase.auth.updateUser({ data })
      if (error) throw error
      message.value = 'Profil enregistré.'
    } else if (signup.value) {
      const { error, data: result } = await supabase.auth.signUp({
        ...credentials, options: { data, emailRedirectTo: location.origin },
      })
      if (error) throw error
      if (!result.session) {
        signup.value = false
        message.value = 'Consultez votre messagerie pour confirmer votre inscription, puis connectez-vous.'
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword(credentials)
      if (error) throw error
    }
  } catch {
    message.value = user.value ? 'Profil non enregistré.' : signup.value
      ? 'Inscription impossible. Vérifiez les champs ou réessayez plus tard.'
      : 'Connexion impossible. Vérifiez vos identifiants et la confirmation de votre adresse.'
  } finally {
    password.value = ''
    busy.value = false
  }
}

async function logout() {
  if (!supabase) return
  busy.value = true
  try {
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) throw error
  } catch {
    message.value = 'Déconnexion impossible. Réessayez.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <header class="wrap flex flex-wrap items-center justify-between gap-3 py-6">
    <div class="flex items-center gap-3">
      <img src="/favicon.svg" alt="" width="36" height="36">
      <span class="font-semibold tracking-[.24em]">SPATIA</span>
    </div>
    <div v-if="ready" class="flex flex-wrap items-center gap-4 text-sm">
      <span v-if="user" class="text-muted">Espace privé</span>
      <button v-if="supabase" class="underline underline-offset-4" @click="openAccount()">
        {{ user ? 'Mon profil' : 'Se connecter' }}
      </button>
    </div>
  </header>
  <main v-if="!ready" class="wrap" role="status">Ouverture de votre espace…</main>
  <Gallery v-else-if="user && supabase" :key="user.id" :user-id="user.id" :client="supabase" :start="starting" />
  <main v-else class="wrap pb-16">
    <section class="hero grid md:grid-cols-2">
      <div class="flex flex-col items-start justify-center p-7 lg:p-14">
        <p class="eyebrow">Atelier d’intérieur</p>
        <h1 class="my-5">Imaginez votre intérieur</h1>
        <p class="max-w-sm text-muted">Connectez-vous ou créez un compte pour commencer un projet et le retrouver sur tous vos appareils.</p>
        <button class="primary mt-7" :disabled="!supabase" @click="openAccount(true)">Commencer un projet</button>
        <p v-if="!supabase" role="alert" class="mt-4 text-sm text-red-900">Connexion indisponible : Supabase n’est pas configuré.</p>
      </div>
      <img class="h-full max-h-[420px] w-full object-cover" src="/atelier.svg" alt="">
    </section>
    <ol class="mt-9 grid gap-6 sm:grid-cols-3">
      <li v-for="([title, text], index) in steps" :key="title" class="border-t border-line pt-5">
        <span class="eyebrow text-muted">{{ index + 1 }}</span>
        <h2 class="mt-2">{{ title }}</h2>
        <p class="mt-2 text-sm text-muted">{{ text }}</p>
      </li>
    </ol>
  </main>
  <dialog ref="dialog" aria-labelledby="account-title" @close="password = ''" @cancel="busy && $event.preventDefault()">
    <form class="grid gap-5 p-6 sm:p-9" @submit.prevent="submit">
      <h2 id="account-title">{{ user ? 'Mon profil' : signup ? 'Créer un compte' : 'Connexion' }}</h2>
      <p v-if="user" class="wrap-anywhere">{{ user.email }}</p>
      <p v-else class="text-sm text-muted">Vos projets, photos et plans sont enregistrés dans votre espace privé.</p>
      <label v-if="user || signup">Nom affiché
        <input v-model="name" maxlength="60" autocomplete="nickname">
      </label>
      <template v-if="!user">
        <label>Adresse e-mail
          <input v-model="email" type="email" required autocomplete="email">
        </label>
        <label>Mot de passe
          <input v-model="password" type="password" required :minlength="signup ? 8 : 1"
            :autocomplete="signup ? 'new-password' : 'current-password'">
        </label>
        <small v-if="signup">8 caractères minimum.</small>
      </template>
      <p role="status">{{ message }}</p>
      <button class="primary" :disabled="busy">{{ user ? 'Enregistrer' : signup ? 'Créer mon compte' : 'Connexion' }}</button>
      <button v-if="user" type="button" :disabled="busy" @click="logout">Se déconnecter</button>
      <button v-else type="button" :disabled="busy" @click="signup = !signup; message = ''; password = ''">
        {{ signup ? 'Déjà inscrit ? Se connecter' : 'Créer un compte' }}
      </button>
      <button type="button" :disabled="busy" @click="dialog?.close()">Fermer</button>
    </form>
  </dialog>
</template>
