<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { footprint, type Scene } from './scene'
import Viewport from './Viewport.vue'

defineProps<{ scene: Scene, name: string, wide: boolean }>()
const host = ref<HTMLElement>()
const viewport = ref<InstanceType<typeof Viewport>>()
const visible = ref(false)
const flat = ref(false)
const interactive = ref(false)
let observer: IntersectionObserver

onMounted(() => {
  observer = new IntersectionObserver(([entry]) => {
    visible.value = !!entry?.isIntersecting
    if (!visible.value) interactive.value = false
  })
  observer.observe(host.value!)
})
onUnmounted(() => observer.disconnect())
</script>

<template>
  <section ref="host" :aria-label="`Aperçu de ${name}`" class="grid min-w-0 gap-2">
    <div class="flex items-center justify-between gap-2 text-sm">
      <div class="flex rounded-full border border-line bg-white p-1">
        <button class="rounded-full px-4 aria-pressed:bg-ink aria-pressed:text-white"
          :aria-pressed="!flat" @click="flat = false">3D</button>
        <button class="rounded-full px-4 aria-pressed:bg-ink aria-pressed:text-white"
          :aria-pressed="flat" @click="flat = true; interactive = false">Plan 2D</button>
      </div>
      <button v-if="!flat && interactive" class="underline" @click="viewport?.reset()">Recentrer</button>
    </div>
    <div class="relative min-w-0 overflow-hidden rounded-xl bg-[#eae8df]"
      :class="wide ? 'h-[clamp(16rem,45svh,31rem)]' : 'h-64'">
      <svg v-if="flat" class="size-full border-8 bg-white" :style="{borderColor:scene.wall}"
        :viewBox="`0 0 ${scene.width} ${scene.depth}`" role="img" :aria-label="`Plan de ${name}`">
        <rect :width="scene.width" :height="scene.depth" :fill="scene.floor"/>
        <rect v-for="obj in scene.items" :key="obj.id" :fill="obj.color" stroke="#20372f" stroke-width=".02"
          :x="obj.x-footprint(obj)[0]/2" :y="obj.z-footprint(obj)[1]/2" :width="footprint(obj)[0]" :height="footprint(obj)[1]"/>
      </svg>
      <template v-else-if="visible">
        <Viewport ref="viewport" preview :interactive="interactive" :scene="scene" />
        <button v-if="!viewport?.failed" :aria-pressed="interactive"
          class="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-ink px-5 text-sm whitespace-nowrap text-white shadow-lg"
          @click="interactive = !interactive">{{ interactive ? 'Terminer la visite' : 'Explorer en 3D' }}</button>
      </template>
    </div>
    <p v-if="interactive" class="text-xs text-muted">Glissez pour tourner · Pincez pour zoomer</p>
  </section>
</template>
