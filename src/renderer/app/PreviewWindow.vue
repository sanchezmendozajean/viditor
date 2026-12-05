<script setup lang="ts">
import { computed } from 'vue'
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
const title = computed(() => name)
document.title = name

function insertMenu(e: MouseEvent): void {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const items = insertEntries((where) => window.viditor.preview.insert(mediaId, where), true)
  ui.openMenu(new MouseEvent('click', { clientX: r.right - 240, clientY: r.top - items.length * 22 - 12 }), items)
}
</script>

<template>
  <div class="win" data-testid="preview-window">
    <MediaPlayer :media-id="mediaId" :name="title" :kind="kind" :has-proxy="hasProxy" :start-at="startAt" max-height="100%">
      <template #actions>
        <button class="btn primary" title="Inserta el medio en la línea de tiempo de la ventana principal" data-testid="preview-window-insert" @click="insertMenu"><Icon name="plus" :size="13" /> Insertar <Icon name="down" :size="11" /></button>
      </template>
    </MediaPlayer>
    <ContextMenu />
  </div>
</template>

<style scoped>
.win { height: 100vh; padding: 12px; display: flex; background: var(--bg-app, #1b1b1b); color: var(--text); }
.win :deep(.body) { height: 100%; }
.btn { display: inline-flex; align-items: center; gap: 6px; }
</style>
