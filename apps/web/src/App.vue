<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import type { User } from '@supabase/supabase-js'
import { failedLink, recoveryLink, supabase } from './supabase'
import Gallery from './Gallery.vue'

const user = shallowRef<User | null>(null)
const ready = ref(!supabase)
const dialog = ref<HTMLDialogElement>()
type Mode = 'login' | 'signup' | 'forgot' | 'profile' | 'password' | 'recovery'
const mode = ref<Mode>('login')
const titles: Record<Mode, string> = {
  login: 'Connexion', signup: 'Créer un compte', forgot: 'Mot de passe oublié',
  profile: 'Mon profil', password: 'Changer mon mot de passe', recovery: 'Nouveau mot de passe',
}
const actions: Record<Mode, string> = {
  login: 'Connexion', signup: 'Créer mon compte', forgot: 'Recevoir un lien',
  profile: 'Enregistrer', password: 'Changer le mot de passe', recovery: 'Enregistrer le mot de passe',
}
const choosing = computed(() => ['signup', 'password', 'recovery'].includes(mode.value))
const email = ref('')
const password = ref('')
const current = ref('')
const confirmation = ref('')
const name = ref('')
const message = ref('')
const busy = ref(false)
const starting = ref(false)
const steps = [
  ['Racontez', 'Écrivez ou dictez vos envies, avec ou sans photo de la pièce.'],
  ['Explorez', 'Comparez des plans d’aménagement et modifiez-les en 3D.'],
  ['Visualisez', 'Obtenez une image de votre futur intérieur.'],
]

const subscription = supabase?.auth.onAuthStateChange((event, session) => {
  if (session?.user.id !== user.value?.id) {
    dialog.value?.close()
    message.value = ''
    clearPasswords()
  }
  user.value = session?.user ?? null
  ready.value = true
  if (event === 'PASSWORD_RECOVERY' && recoveryLink) void nextTick(() => {
    show('recovery')
    dialog.value?.showModal()
  })
})
onMounted(() => {
  if (!failedLink) return
  show('login')
  message.value = 'Ce lien a expiré ou a déjà été utilisé. Connectez-vous ou demandez un nouveau lien avec « Mot de passe oublié ? ».'
  dialog.value?.showModal()
})
onUnmounted(() => subscription?.data.subscription.unsubscribe())

function clearPasswords() {
  password.value = current.value = confirmation.value = ''
}

function show(next: Mode) {
  mode.value = next
  message.value = ''
  clearPasswords()
}

function openAccount(start = false) {
  starting.value = start
  show(user.value ? 'profile' : start ? 'signup' : 'login')
  email.value = user.value?.email ?? ''
  name.value = user.value?.user_metadata.display_name ?? ''
  dialog.value?.showModal()
}

const failures: Record<Mode, string> = {
  login: 'Connexion impossible. Vérifiez vos identifiants et la confirmation de votre adresse.',
  signup: 'Inscription impossible. Vérifiez les champs ou réessayez plus tard.',
  forgot: 'Envoi impossible. Patientez quelques minutes avant de réessayer.',
  profile: 'Profil non enregistré.',
  password: 'Mot de passe non modifié. Réessayez plus tard.',
  recovery: 'Mot de passe non modifié. Demandez un nouveau lien.',
}
const reasons: Record<string, string> = {
  same_password: 'Choisissez un mot de passe différent de l’ancien.',
  weak_password: 'Mot de passe trop simple. Choisissez-en un plus long ou plus varié.',
}

async function submit() {
  if (!supabase || busy.value) return
  message.value = ''
  if (['password', 'recovery'].includes(mode.value) && password.value !== confirmation.value) {
    message.value = 'Les deux mots de passe sont différents.'
    return
  }
  busy.value = true
  try {
    const data = { display_name: name.value.trim() }
    const credentials = { email: email.value.trim(), password: password.value }
    if (mode.value === 'profile') {
      const { error } = await supabase.auth.updateUser({ data })
      if (error) throw error
      message.value = 'Profil enregistré.'
    } else if (mode.value === 'signup') {
      const { error, data: result } = await supabase.auth.signUp({
        ...credentials, options: { data, emailRedirectTo: location.origin },
      })
      if (error) throw error
      if (!result.session) {
        show('login')
        message.value = 'Consultez votre messagerie pour confirmer votre inscription, puis connectez-vous.'
      }
    } else if (mode.value === 'forgot') {
      const { error } = await supabase.auth.resetPasswordForEmail(credentials.email, { redirectTo: location.origin })
      if (error) throw error
      message.value = 'Si un compte existe pour cette adresse, un lien vient d’être envoyé. Pensez à vérifier les courriers indésirables.'
    } else if (mode.value === 'login') {
      const { error } = await supabase.auth.signInWithPassword(credentials)
      if (error) throw error
    } else {
      if (mode.value === 'password') {
        const { error } = await supabase.auth.signInWithPassword({ email: user.value!.email!, password: current.value })
        if (error?.code === 'invalid_credentials') {
          message.value = 'Mot de passe actuel incorrect.'
          return
        }
        if (error) throw error
      }
      const { error } = await supabase.auth.updateUser({ password: password.value })
      if (error) throw error
      const { error: remaining } = await supabase.auth.signOut({ scope: 'others' })
      show('profile')
      name.value = user.value?.user_metadata.display_name ?? ''
      message.value = remaining
        ? 'Mot de passe modifié. Vos autres appareils sont peut-être encore connectés.'
        : 'Mot de passe modifié. Vos autres appareils devront se reconnecter.'
    }
  } catch (error) {
    const code = (error as { code?: string }).code ?? ''
    message.value = reasons[code] ?? failures[mode.value]
  } finally {
    clearPasswords()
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
  <dialog ref="dialog" aria-labelledby="account-title" @close="clearPasswords()" @cancel="busy && $event.preventDefault()">
    <form class="grid gap-5 p-6 sm:p-9" @submit.prevent="submit">
      <h2 id="account-title">{{ titles[mode] }}</h2>
      <p v-if="user" class="wrap-anywhere">{{ user.email }}</p>
      <p v-else class="text-sm text-muted">{{ mode === 'forgot'
        ? 'Indiquez votre adresse : vous recevrez un lien pour choisir un nouveau mot de passe.'
        : 'Vos projets, photos et plans sont enregistrés dans votre espace privé.' }}</p>
      <label v-if="mode === 'profile' || mode === 'signup'">Nom affiché
        <input v-model="name" maxlength="60" autocomplete="nickname">
      </label>
      <label v-if="!user">Adresse e-mail
        <input v-model="email" type="email" required autocomplete="email">
      </label>
      <label v-if="mode === 'password'">Mot de passe actuel
        <input v-model="current" type="password" required autocomplete="current-password">
      </label>
      <label v-if="mode === 'login'">Mot de passe
        <input v-model="password" type="password" required autocomplete="current-password">
      </label>
      <template v-if="choosing">
        <label>{{ mode === 'signup' ? 'Mot de passe' : 'Nouveau mot de passe' }}
          <input v-model="password" type="password" required minlength="8" autocomplete="new-password">
        </label>
        <small>8 caractères minimum.</small>
        <label v-if="mode !== 'signup'">Confirmer le mot de passe
          <input v-model="confirmation" type="password" required autocomplete="new-password">
        </label>
      </template>
      <p role="status">{{ message }}</p>
      <button class="primary" :disabled="busy">{{ actions[mode] }}</button>
      <button v-if="mode === 'login' || mode === 'password'" type="button" class="text-sm underline underline-offset-4"
        :disabled="busy" @click="show('forgot')">Mot de passe oublié ?</button>
      <template v-if="mode === 'profile'">
        <button type="button" :disabled="busy" @click="show('password')">Changer mon mot de passe</button>
        <button type="button" :disabled="busy" @click="logout">Se déconnecter</button>
      </template>
      <button v-else-if="user && mode !== 'recovery'" type="button" :disabled="busy" @click="show('profile')">Retour au profil</button>
      <button v-else-if="!user" type="button" :disabled="busy" @click="show(mode === 'login' ? 'signup' : 'login')">
        {{ mode === 'login' ? 'Créer un compte' : mode === 'signup' ? 'Déjà inscrit ? Se connecter' : 'Retour à la connexion' }}
      </button>
      <button type="button" :disabled="busy" @click="dialog?.close()">Fermer</button>
    </form>
  </dialog>
</template>
