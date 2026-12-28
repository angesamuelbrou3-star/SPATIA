<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { catalog, conflict, validScene, type Scene } from './scene'

const props = defineProps<{ scene: Scene, selected?: string }>()
const emit = defineEmits<{ select: [id: string] }>()
const host = ref<HTMLDivElement>()
const failed = ref(false)
const world = new T.Scene()
const model = new T.Group()
world.add(model, new T.HemisphereLight(0xffffff, 0xd6c1a6, 2))
const sun = new T.DirectionalLight(0xfff4e8, 2)
sun.position.set(4, 10, 6)
world.add(sun)
const camera = new T.PerspectiveCamera(42, 1, .01, 500)
let renderer: T.WebGLRenderer | undefined
let orbit: OrbitControls
let resize: ResizeObserver
const render = () => renderer?.render(world, camera)

function reset() {
  if (!renderer || !validScene(props.scene)) return
  const { width, depth, height } = props.scene
  const scale = Math.max(width, depth, height) / Math.min(1, camera.aspect)
  orbit.target.set(width/2, height/3, depth/2)
  camera.position.copy(orbit.target).addScaledVector(new T.Vector3(.95, 1.1, 1.37), scale)
  orbit.update()
  render()
}

function clear() {
  model.traverse(obj => {
    if (obj instanceof T.Mesh) {
      obj.geometry.dispose()
      obj.material.dispose()
    }
  })
  model.clear()
}

function refresh() {
  if (!renderer || !validScene(props.scene)) return
  clear()
  function box(group: T.Group, w: number, h: number, d: number, x: number, y: number, z: number, color: string) {
    const mesh = new T.Mesh(new T.BoxGeometry(w,h,d), new T.MeshStandardMaterial({ color }))
    mesh.position.set(x,y,z)
    group.add(mesh)
  }
  const { width, depth, height, wall, floor, items } = props.scene
  box(model,width,.06,depth,width/2,-.03,depth/2,floor)
  box(model,width,height,.05,width/2,height/2,-.025,wall)
  box(model,.05,height,depth,-.025,height/2,depth/2,wall)
  for (const i of items) {
    const { width:w, height:h, depth:d, kind } = i
    const group = new T.Group()
    group.name = catalog[kind][0]
    group.userData.id = i.id
    group.position.set(i.x,0,i.z)
    group.rotation.y = i.turn * Math.PI/2
    const tint = conflict(props.scene, i) ? '#c64135' : i.color
    const seat = kind === 'sofa' || kind === 'chair' || kind === 'bed'
    if (seat || kind === 'desk' || kind === 'diningtable') {
      const level = seat ? h*.52 : h
      const thick = kind === 'chair' || !seat ? h*.09 : h*.37
      box(group,w,thick,d,0,level-thick/2,0,tint)
      for (const a of [-1,1]) for (const b of [-1,1])
        box(group,w*.055,level-thick,d*.09,a*w*.43,(level-thick)/2,b*d*.41,'#503c31')
      if (seat) box(group,w,h-level,d*.14,0,(h+level)/2,-d*.43,tint)
      if (kind === 'sofa') for (const a of [-1,1])
        box(group,w*.09,h*.25,d*.86,a*w*.455,level+h*.125,d*.07,tint)
    } else if (kind === 'shelf') {
      for (const a of [-1,1]) box(group,w*.06,h,d,a*w*.47,h/2,0,tint)
      for (let j=0;j<5;j++) box(group,w*.88,h*.04,d,0,h*(.02+.24*j),0,tint)
    } else if (kind === 'tvmonitor') {
      box(group,w,h*.7,d*.18,0,h*.65,0,'#24292b')
      box(group,w*.1,h*.3,d*.2,0,h*.15,0,tint)
      box(group,w*.6,h*.05,d,0,h*.025,0,tint)
    } else {
      box(group,w*.7,h*.4,d*.7,0,h*.2,0,tint)
      const leaf = new T.Mesh(new T.SphereGeometry(.5), new T.MeshStandardMaterial({ color:'#436445' }))
      leaf.scale.set(w,h*.6,d)
      leaf.position.y = h*.7
      group.add(leaf)
    }
    model.add(group)
    if (props.selected === i.id) {
      const ring = new T.Mesh(new T.BoxGeometry(w+.04,.012,d+.04), new T.MeshBasicMaterial({color:'#287c78'}))
      ring.position.copy(group.position)
      ring.rotation.copy(group.rotation)
      ring.name = 'selection'
      model.add(ring)
    }
  }
  render()
}

function pick(event: MouseEvent) {
  if (!renderer) return
  const rect = renderer.domElement.getBoundingClientRect()
  const ray = new T.Raycaster()
  ray.setFromCamera(new T.Vector2(2*(event.clientX-rect.left)/rect.width-1, 1-2*(event.clientY-rect.top)/rect.height),camera)
  const hit = ray.intersectObjects(model.children, true)[0]
  if (hit?.object.parent?.userData.id) emit('select', hit.object.parent.userData.id)
}

function download(blob: Blob, filename: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const pngError = ref(false)
function exportPng() {
  if (!renderer) return
  pngError.value = false
  const marker = model.getObjectByName('selection')
  if (marker) marker.visible = false
  try {
    // Capture immediately after drawing: WebGL clears the buffer between frames.
    render()
    renderer.domElement.toBlob(blob => {
      if (blob) download(blob, 'spatia.png')
      else pngError.value = true
    }, 'image/png')
  } catch {
    pngError.value = true
  } finally {
    if (marker) marker.visible = true
    render()
  }
}

async function exportGlb() {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const copy = model.clone()
  const marker = copy.getObjectByName('selection')
  marker?.removeFromParent()
  const bytes = await new GLTFExporter().parseAsync(copy, { binary: true })
  if (!(bytes instanceof ArrayBuffer)) return
  download(new Blob([bytes], { type: 'model/gltf-binary' }), 'spatia.glb')
}
defineExpose({ reset, exportGlb, exportPng, failed })

onMounted(() => {
  try {
    renderer = new T.WebGLRenderer({ antialias: true })
  } catch {
    failed.value = true
    return
  }
  renderer.setClearColor('#eae8df')
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  host.value!.append(renderer.domElement)
  orbit = new OrbitControls(camera, renderer.domElement)
  orbit.maxPolarAngle = Math.PI/2 - .01
  orbit.addEventListener('change', render)
  resize = new ResizeObserver(([entry]) => {
    if (!entry || !renderer) return
    const {width,height} = entry.contentRect
    if (!width || !height) return
    renderer.setSize(width,height)
    camera.aspect = width/height
    camera.updateProjectionMatrix()
    reset()
  })
  resize.observe(host.value!)
  refresh()
  reset()
})
watch(() => [props.scene,props.selected], refresh, {deep:true})
watch(() => [props.scene.width,props.scene.depth,props.scene.height], () => {
  if (validScene(props.scene)) reset()
})
onUnmounted(() => {
  resize?.disconnect()
  orbit?.dispose()
  clear()
  renderer?.dispose()
})
</script>

<template>
  <div ref="host" class="h-[46vh] min-h-72 overflow-hidden rounded-xl bg-[#eae8df] lg:h-[62vh]" @click="pick">
    <p v-if="failed" role="alert" class="p-6">WebGL indisponible. Activez l’accélération graphique pour afficher la pièce.</p>
  </div>
  <p v-if="pngError" role="alert" class="text-red-900">Impossible d’exporter la vue en PNG.</p>
</template>
