<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { holdSpans } from '@shared/clip-time'
import * as ops from '@shared/timeline-ops'
import { useProjectStore } from '@/stores/project'
import { useTimelineStore } from '@/stores/timeline'
import { useUiStore } from '@/stores/ui'
import { engine } from '@/engine/engine'
import Icon from '../components/Icon.vue'
import ScrubNumber from '../components/ScrubNumber.vue'

/**
 * Ventana flotante con las pausas del clip seleccionado. Se arrastra desde su barra de título y queda siempre dentro de
 * la ventana principal. Al seleccionar otro clip muestra las pausas de ese clip.
 */
const ui = useUiStore()
const tl = useTimelineStore()
const project = useProjectStore()

const W = 340
const root = ref<HTMLElement | null>(null)

const clip = computed(() => tl.selectedClips[0])
const media = computed(() => project.project?.media.find((m) => m.id === clip.value?.mediaId))
/** Una pausa solo tiene sentido en medios que avanzan en el tiempo */
const holdable = computed(() => media.value?.kind === 'video' || media.value?.kind === 'audio')
const locked = computed(() => (clip.value ? tl.isLocked(clip.value.trackId) : false))
const frame = computed(() => (project.project ? ops.frameDuration(project.project) : 1 / 30))
const rows = computed(() => (clip.value ? holdSpans(clip.value).map((s) => ({ id: s.hold.id, start: s.start, duration: s.hold.duration })) : []))
const total = computed(() => rows.value.reduce((a, r) => a + r.duration, 0))
const onClip = computed(() => {
  const c = clip.value
  return Boolean(c) && tl.playhead >= (c as NonNullable<typeof c>).start - 1e-6 && tl.playhead < ops.clipEnd(c as NonNullable<typeof c>) - frame.value / 2
})
const addHint = computed(() => {
  if (!clip.value) return 'Selecciona un clip'
  if (!holdable.value) return 'Solo los clips de video o audio admiten pausas'
  if (locked.value) return 'La pista está bloqueada'
  if (!onClip.value) return 'Coloca el cabezal sobre el clip'
  return 'Agrega una pausa de 1 s donde está el cabezal'
})
const canAdd = computed(() => Boolean(clip.value) && holdable.value && !locked.value && onClip.value)

function add(): void {
  if (clip.value && canAdd.value) tl.addHold(clip.value.id, tl.playhead)
}
function go(t: number): void {
  tl.revealPlayhead = true
  engine.seek(t)
}

// Un arrastre sobre un número = un solo comando en el historial
let before = ''
const begin = (): void => {
  before = tl.snapshot()
}
const finish = (label: string): void => tl.commit(label, before)
const liveDuration = (id: string, v: number): void => {
  const c = clip.value
  if (c) tl.liveEdit((p) => ops.setHoldDuration(p, c.id, id, v))
}
const liveTime = (id: string, v: number): void => {
  const c = clip.value
  if (c) tl.liveEdit((p) => ops.setHoldTime(p, c.id, id, v))
}

// ───── Arrastre de la ventana ─────
const pos = ui.holdsPos
const clampPos = (): void => {
  const h = root.value?.offsetHeight ?? 200
  pos.x = Math.min(Math.max(0, pos.x), Math.max(0, window.innerWidth - W))
  pos.y = Math.min(Math.max(0, pos.y), Math.max(0, window.innerHeight - Math.min(h, 60)))
}
function dragStart(e: PointerEvent): void {
  if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
  const el = e.currentTarget as HTMLElement
  el.setPointerCapture(e.pointerId)
  const dx = e.clientX - pos.x
  const dy = e.clientY - pos.y
  const move = (ev: PointerEvent): void => {
    pos.x = ev.clientX - dx
    pos.y = ev.clientY - dy
    clampPos()
  }
  const up = (ev: PointerEvent): void => {
    el.releasePointerCapture(ev.pointerId)
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
  }
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', up)
}
function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) ui.holdsOpen = false
}
onMounted(() => {
  if (pos.x < 0) {
    pos.x = Math.max(0, window.innerWidth - W - 330)
    pos.y = 110
  }
  clampPos()
  window.addEventListener('resize', clampPos)
  window.addEventListener('keydown', onKey)
})
onUnmounted(() => {
  window.removeEventListener('resize', clampPos)
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div ref="root" class="holds" :style="{ left: pos.x + 'px', top: pos.y + 'px', width: W + 'px' }" role="dialog" aria-label="Pausas del clip" data-testid="holds-window">
    <header class="bar" @pointerdown="dragStart">
      <span class="badge"><Icon name="pause" :size="13" /></span>
      <div class="titles">
        <h2>Pausas</h2>
        <p>{{ clip ? clip.name : 'Ningún clip seleccionado' }}</p>
      </div>
      <button class="x" title="Cerrar" aria-label="Cerrar" data-testid="holds-close" @click="ui.holdsOpen = false"><Icon name="x" :size="14" /></button>
    </header>

    <div class="body">
      <button class="btn primary add" :disabled="!canAdd" :title="addHint" data-testid="holds-add" @click="add">
        <Icon name="plus" :size="13" />Agregar una pausa en la posición del cabezal
      </button>

      <p v-if="!clip" class="dim empty" data-testid="holds-empty">Selecciona un clip en la línea de tiempo para ver y editar sus pausas.</p>
      <p v-else-if="!holdable" class="dim empty" data-testid="holds-empty">Este clip no admite pausas: solo los clips de video o audio.</p>
      <p v-else-if="rows.length === 0" class="dim empty" data-testid="holds-empty">Este clip no tiene pausas. Durante una pausa la imagen se queda quieta, el audio calla y las demás pistas siguen avanzando.</p>

      <ul v-else class="list" data-testid="holds-list">
        <li v-for="(r, i) in rows" :key="r.id" class="row" data-testid="hold-row">
          <span class="n mono">{{ i + 1 }}</span>
          <div class="fields">
            <label>Desde</label>
            <ScrubNumber :model-value="r.start" :decimals="2" :step="frame" :min="0" suffix=" s" :disabled="locked" data-testid="hold-start" title="Instante de la línea de tiempo en que se detiene el clip" @start="begin" @update:model-value="liveTime(r.id, $event)" @end="finish('Mover pausa')" />
            <label>Dura</label>
            <ScrubNumber :model-value="r.duration" :decimals="2" :step="frame" :min="frame" suffix=" s" :disabled="locked" data-testid="hold-duration" title="Cuánto se detiene. Los clips siguientes de la pista se desplazan" @start="begin" @update:model-value="liveDuration(r.id, $event)" @end="finish('Cambiar duración de la pausa')" />
          </div>
          <div class="acts">
            <button class="icon-btn" title="Ir al inicio de la pausa" data-testid="hold-go" @click="go(r.start)"><Icon name="locate" :size="13" /></button>
            <button class="icon-btn" title="Quitar la pausa" :disabled="locked" data-testid="hold-remove" @click="clip && tl.removeHold(clip.id, r.id)"><Icon name="trash" :size="13" /></button>
          </div>
        </li>
      </ul>
    </div>

    <footer v-if="rows.length" class="foot dim" data-testid="holds-total">
      {{ rows.length }} {{ rows.length === 1 ? 'pausa' : 'pausas' }} · el clip se alarga {{ total.toFixed(2) }} s
    </footer>
  </div>
</template>

<style scoped>
.holds {
  position: fixed; z-index: 60; max-height: 70vh; display: flex; flex-direction: column; background: var(--bg-panel);
  border: 1px solid var(--border-subtle); border-radius: 6px; overflow: hidden; box-shadow: 0 0 0 1px #0008, 0 12px 36px #000b; font-size: 12px;
}
.bar {
  display: flex; align-items: center; gap: 8px; padding: 7px 7px 7px 10px; cursor: move; user-select: none; touch-action: none;
  background: var(--bg-panel-header); border-bottom: 1px solid var(--border); box-shadow: inset 0 2px 0 var(--accent);
}
.badge {
  flex: none; width: 24px; height: 24px; border-radius: 5px; display: grid; place-items: center; color: var(--accent);
  background: color-mix(in srgb, var(--accent) 16%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
}
.titles { flex: 1; min-width: 0; }
h2 { margin: 0; font-size: 12.5px; font-weight: 600; line-height: 1.25; }
.titles p { margin: 0; font-size: 11px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.x { flex: none; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; background: none; border: 0; border-radius: 4px; cursor: pointer; color: var(--text-dim); }
.x:hover { background: var(--bg-hover); color: var(--text); }
.body { padding: 10px; overflow: auto; display: flex; flex-direction: column; gap: 10px; }
.add { display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; padding: 6px 8px; }
.empty { margin: 0; line-height: 1.45; }
.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.row { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 8px; background: var(--bg-input); border: 1px solid var(--border-subtle); border-radius: 4px; }
.n { flex: none; width: 16px; text-align: center; color: var(--text-dim); }
.fields { flex: 1; min-width: 0; display: grid; grid-template-columns: 38px 1fr; gap: 4px 6px; align-items: center; }
.fields label { color: var(--text-dim); }
.acts { flex: none; display: flex; flex-direction: column; gap: 2px; }
.foot { padding: 6px 10px; border-top: 1px solid var(--border); background: #1f1f1f; font-size: 11px; }
</style>
