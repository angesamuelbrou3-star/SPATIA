<script setup lang="ts">
import { onUnmounted, ref } from 'vue'

interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: (event: { resultIndex: number, results: ArrayLike<{ isFinal: boolean, 0: { transcript: string } }> }) => void
  onerror: (event: { error: string }) => void
  onend: () => void
  start(): void
  stop(): void
  abort(): void
}
type Constructor = new () => Recognition
const browser = window as Window & { SpeechRecognition?: Constructor, webkitSpeechRecognition?: Constructor }
const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
const text = defineModel<string>({ required: true })
const recording = defineModel<boolean>('recording', { required: true })
const message = ref('')
let current: Recognition | undefined

function toggle() {
  if (!Recognizer) return
  if (current) {
    current.stop()
    return
  }
  message.value = ''
  try {
    const mic = new Recognizer()
    current = mic
    mic.lang = 'fr-FR'
    mic.continuous = true
    mic.interimResults = false
    mic.onresult = event => {
      if (current !== mic) return
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index]
        if (!result?.isFinal) continue
        const next = `${text.value.trim()} ${result[0].transcript.trim()}`.trim()
        text.value = next.slice(0,1500)
        if (next.length >= 1500) {
          message.value = 'Limite de 1 500 caractères atteinte.'
          mic.stop()
          break
        }
      }
    }
    mic.onend = () => {
      if (current !== mic) return
      current = undefined
      recording.value = false
    }
    mic.onerror = event => {
      if (current !== mic) return
      message.value = event.error === 'not-allowed' ? 'Accès au micro refusé. Autorisez-le ou écrivez votre demande.'
        : 'Dictée interrompue. Réessayez ou continuez au clavier.'
      mic.onend()
    }
    recording.value = true
    mic.start()
  } catch {
    current = undefined
    recording.value = false
    message.value = 'Micro indisponible. Continuez au clavier.'
  }
}
onUnmounted(() => {
  const mic = current
  current = undefined
  mic?.abort()
  recording.value = false
})
</script>

<template>
  <div class="text-sm">
    <template v-if="Recognizer">
      <button type="button" class="rounded-full border border-ink px-4" :aria-pressed="recording" @click="toggle">
        {{ recording ? 'Arrêter la dictée' : 'Dicter ma demande' }}
      </button>
      <p class="mt-2 text-muted">La dictée peut envoyer l’audio au service vocal du navigateur. SPATIA ne conserve pas l’audio.</p>
    </template>
    <p v-else>Dictée indisponible sur ce navigateur. Utilisez le clavier ou son micro intégré.</p>
    <p role="status">{{ recording ? 'Écoute en cours…' : message }}</p>
  </div>
</template>
