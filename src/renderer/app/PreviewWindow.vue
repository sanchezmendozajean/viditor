<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { useUiStore } from '@/stores/ui'
import { insertEntries } from './components/insert-menu'
import ContextMenu from './components/ContextMenu.vue'
import MediaPlayer from './components/MediaPlayer.vue'
import Icon from './components/Icon.vue'

/** Contenido de la ventana de previsualización independiente (`#preview=<id>&kind=…`). No tiene proyecto propio: inserta pidiéndolo a la ventana principal. */
const params = new URLSearchParams(location.hash.slice(1))
const mediaId = params.get('preview') ?? ''
const kindParam = params.get('kind')
const kind = (kindParam === 'audio' || kindParam === 'image' ? kindParam : 'video') as 'video' | 'audio' | 'image'
const name = params.get('name') ?? ''
const hasProxy = params.get('proxy') === '1'
const startAt = Number(params.get('t')) || 0
const ui = useUiStore()
const win = window.viditor.window
document.title = name
let offMax: (() => void) | undefined
const onKey = (e: KeyboardEvent): void => {
  if (e.key === 'Escape') win.close()
}
onMounted(() => {
  offMax = win.onMaximizedChange((m) => (ui.maximized = m))
  window.addEventListener('keydown', onKey)
})
onUnmounted(() => {
  offMax?.()
  window.removeEventListener('keydown', onKey)
})

function insertMenu(e: MouseEvent): void {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const items = insertEntries((where) => window.viditor.preview.insert(mediaId, where), true)
  ui.openMenu(new MouseEvent('click', { clientX: r.right - 240, clientY: r.top - items.length * 22 - 12 }), items)
}
</script>

<template>
  <div class="win" data-testid="preview-window">
    <div class="titlebar drag">
      <div class="logo" aria-label="Viditor">V</div>
      <div class="title"><Icon :name="kind === 'audio' ? 'music' : kind === 'image' ? 'image' : 'film'" :size="13" /><span>{{ name }}</span></div>
      <div class="ctl no-drag">
        <button class="wbtn" title="Minimizar" @click="win.minimize()"><Icon name="minus" :size="14" /></button>
        <button class="wbtn" :title="ui.maximized ? 'Restaurar' : 'Maximizar'" @click="win.toggleMaximize()"><Icon :name="ui.maximized ? 'copy' : 'square'" :size="12" /></button>
        <button class="wbtn close" title="Cerrar (Esc)" data-testid="preview-window-close" @click="win.close()"><Icon name="x" :size="14" /></button>
      </div>
    </div>
    <div class="content">
      <MediaPlayer :media-id="mediaId" :name="name" :kind="kind" :has-proxy="hasProxy" :start-at="startAt" max-height="100%">
        <template #actions>
          <button class="btn primary" title="Inserta el medio en la línea de tiempo de la ventana principal" data-testid="preview-window-insert" @click="insertMenu"><Icon name="plus" :size="13" /> Insertar <Icon name="down" :size="11" /></button>
        </template>
      </MediaPlayer>
    </div>
    <ContextMenu />
  </div>
</template>

<style scoped>
.win { height: 100vh; display: flex; flex-direction: column; background: var(--bg-app, #1b1b1b); color: var(--text); }
.titlebar { display: flex; align-items: center; height: 32px; background: var(--bg-panel-header); border-bottom: 1px solid var(--border); flex: none; }
.logo { width: 32px; height: 32px; display: grid; place-items: center; font-weight: 700; color: #fff; background: var(--accent); }
.title { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; gap: 6px; color: var(--text-dim); pointer-events: none; }
.title span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ctl { display: flex; height: 100%; }
.wbtn { width: 46px; height: 100%; background: none; border: 0; color: var(--text-dim); cursor: pointer; display: grid; place-items: center; }
.wbtn:hover { background: var(--bg-hover); color: var(--text); }
.wbtn.close:hover { background: var(--danger); color: #fff; }
.content { flex: 1; min-height: 0; padding: 12px; display: flex; }
.content :deep(.body) { height: 100%; }
.btn { display: inline-flex; align-items: center; gap: 6px; }
</style>
