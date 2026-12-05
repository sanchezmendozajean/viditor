<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import Icon from './Icon.vue'

/**
 * Reproductor de un medio del proyecto (video, audio o imagen) con controles propios fuera de la imagen.
 * Lo usan el modal de previsualización y la ventana de previsualización independiente; las acciones (Insertar…) van en el slot.
 */
const props = defineProps<{
  mediaId: string
  name: string
  kind: 'video' | 'audio' | 'image'
  /** Hay un proxy al que recurrir si el original no se puede reproducir */
  hasProxy: boolean
  /** Segundo desde el que empezar */
  startAt?: number
  /** Alto máximo del video (CSS) */
  maxHeight?: string
}>()

const failed = ref(false)
// Si el original no se puede reproducir (códec/contenedor), se intenta con el proxy cuando existe.
const useProxy = ref(false)
const src = computed(() => window.viditor.media.sourceUrl(props.mediaId, useProxy.value))
const poster = computed(() => window.viditor.media.thumbnailUrl(props.mediaId))

const player = ref<HTMLMediaElement | null>(null)
const playing = ref(false)
const time = ref(0)
const duration = ref(0)
const muted = ref(false)
const volume = ref(1)
const hasMedia = computed(() => props.kind !== 'image' && !failed.value)

function sync(): void {
  const el = player.value
  if (!el) return
  playing.value = !el.paused
  time.value = el.currentTime
  duration.value = Number.isFinite(el.duration) ? el.duration : 0
}
function onLoaded(): void {
  const el = player.value
  if (el && props.startAt && el.currentTime === 0) el.currentTime = Math.min(props.startAt, Number.isFinite(el.duration) ? el.duration : props.startAt)
  sync()
}
function toggle(): void {
  const el = player.value
  if (!el) return
  if (el.paused) void el.play()
  else el.pause()
}
function seek(e: Event): void {
  if (player.value) player.value.currentTime = Number((e.target as HTMLInputElement).value)
}
function setVolume(e: Event): void {
  volume.value = Number((e.target as HTMLInputElement).value)
  muted.value = volume.value === 0
  if (player.value) {
    player.value.volume = volume.value
    player.value.muted = muted.value
  }
}
function toggleMute(): void {
  muted.value = !muted.value
  if (player.value) player.value.muted = muted.value
}
function fmt(s: number): string {
  const t = Math.floor(s)
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}
function onKey(e: KeyboardEvent): void {
  if (e.code === 'Space' && hasMedia.value && (e.target as HTMLElement).tagName !== 'BUTTON') {
    e.preventDefault()
    toggle()
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))

function onError(): void {
  if (!useProxy.value && props.hasProxy) useProxy.value = true
  else failed.value = true
}

defineExpose({ time, playing })
</script>

<template>
  <div class="body" data-testid="media-player">
    <p v-if="failed" class="dim fail">No se puede reproducir este archivo en la vista previa.</p>
    <img v-else-if="kind === 'image'" :src="src" :alt="name" :style="{ maxHeight }" />
    <audio v-else-if="kind === 'audio'" :key="src" ref="player" :src="src" autoplay @error="onError" @play="sync" @pause="sync" @timeupdate="sync" @loadedmetadata="onLoaded" @durationchange="sync" />
    <video v-else :key="src" ref="player" :src="src" :poster="poster" autoplay :style="{ maxHeight }" @error="onError" @play="sync" @pause="sync" @timeupdate="sync" @loadedmetadata="onLoaded" @durationchange="sync" @click="toggle" />
    <footer>
      <div v-if="hasMedia" class="ctrl" data-testid="preview-controls">
        <button class="ib" :title="playing ? 'Pausar' : 'Reproducir'" @click="toggle"><Icon :name="playing ? 'pause' : 'play'" :size="15" /></button>
        <span class="mono tm">{{ fmt(time) }} / {{ fmt(duration) }}</span>
        <input class="seek" type="range" min="0" :max="duration || 0" step="0.05" :value="time" aria-label="Posición" @input="seek" />
        <button class="ib" :title="muted ? 'Activar sonido' : 'Silenciar'" @click="toggleMute"><Icon :name="muted || volume === 0 ? 'volOff' : 'vol'" :size="15" /></button>
        <input class="vol" type="range" min="0" max="1" step="0.05" :value="muted ? 0 : volume" aria-label="Volumen" @input="setVolume" />
      </div>
      <slot name="actions" />
    </footer>
  </div>
</template>

<style scoped>
.body { width: 100%; display: flex; flex-direction: column; min-height: 0; }
video, img { display: block; width: 100%; min-height: 0; flex: 1 1 auto; object-fit: contain; background: #000; }
audio { display: none; }
video { cursor: pointer; }
.fail { padding: 40px 0; text-align: center; }
footer { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 12px; margin-top: 12px; }
.ctrl { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0; }
.ib { display: grid; place-items: center; width: 26px; height: 26px; padding: 0; background: none; border: 0; border-radius: 3px; cursor: pointer; color: var(--text); }
.ib:hover { background: var(--bg-hover); }
.tm { font-size: 11px; color: var(--text-dim); white-space: nowrap; }
.seek { flex: 1; min-width: 0; }
.vol { width: 80px; }
</style>
