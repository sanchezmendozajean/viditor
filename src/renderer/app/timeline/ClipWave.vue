<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import type { Waveform } from '@shared/ipc'

/** Tramo en que el clip avanza: de `u0` a `u1` s desde su inicio (en la línea de tiempo), empezando en `src0` s del medio. Entre tramos hay pausas (silencio). */
export interface WaveSegment { u0: number; u1: number; src0: number }
const props = defineProps<{ wave: Waveform; segments: WaveSegment[]; duration: number; speed: number; width: number; height: number; color: string }>()
const canvas = ref<HTMLCanvasElement | null>(null)
const MAX_W = 4096

function draw(): void {
  const c = canvas.value
  if (!c) return
  const w = Math.max(1, Math.min(MAX_W, Math.round(props.width)))
  const h = Math.max(1, Math.round(props.height))
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = props.color
  const { peaks, perSecond } = props.wave
  const mid = h / 2
  // Tiempo del medio que se oye bajo la columna `x`; null si cae en una pausa
  const srcAt = (x: number): number | null => {
    const u = (x / w) * props.duration
    const seg = props.segments.find((s) => u >= s.u0 - 1e-9 && u < s.u1 - 1e-9)
    return seg ? seg.src0 + (u - seg.u0) * props.speed : null
  }
  for (let x = 0; x < w; x++) {
    const t0 = srcAt(x)
    if (t0 === null) continue
    const t1 = t0 + (props.duration / w) * props.speed
    const i0 = Math.floor(t0 * perSecond)
    const i1 = Math.max(i0 + 1, Math.ceil(t1 * perSecond))
    let peak = 0
    for (let i = i0; i < i1 && i < peaks.length; i++) peak = Math.max(peak, peaks[i] ?? 0)
    const amp = Math.max(1, (peak / 255) * mid)
    ctx.fillRect(x, mid - amp, 1, amp * 2)
  }
}

onMounted(draw)
watch(() => [props.wave, props.segments, props.duration, props.speed, Math.round(props.width), props.height, props.color], draw)
</script>

<template><canvas ref="canvas" class="wave" /></template>

<style scoped>
.wave { width: 100%; height: 100%; display: block; pointer-events: none; }
</style>
