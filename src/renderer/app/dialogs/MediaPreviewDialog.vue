<script setup lang="ts">
import { computed, ref } from 'vue'
import { useProjectStore } from '@/stores/project'
import { useUiStore } from '@/stores/ui'
import { insertMenuItems } from '../components/insert-menu'
import Modal from '../components/Modal.vue'
import Icon from '../components/Icon.vue'
import MediaPlayer from '../components/MediaPlayer.vue'

const ui = useUiStore()
const project = useProjectStore()
const media = computed(() => project.project?.media.find((m) => m.id === ui.previewMediaId) ?? null)
const name = computed(() => media.value?.path.split('/').pop() ?? '')
const player = ref<InstanceType<typeof MediaPlayer> | null>(null)

function close(): void {
  ui.previewMediaId = null
}
function insertMenu(e: MouseEvent): void {
  if (!media.value) return
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  // El menú se abre hacia arriba desde el botón (queda en la parte inferior del modal).
  const items = insertMenuItems(media.value.id, close)
  ui.openMenu(new MouseEvent('click', { clientX: r.right - 240, clientY: r.top - items.length * 22 - 12 }), items)
}
/** Pasa la previsualización a una ventana independiente (arrastrable fuera de la ventana principal) y cierra el modal. */
function popOut(): void {
  const m = media.value
  if (!m || (m.kind !== 'video' && m.kind !== 'audio' && m.kind !== 'image')) return
  window.viditor.preview.open({ mediaId: m.id, name: name.value, kind: m.kind, proxy: !!m.proxy, time: player.value?.time ?? 0 })
  close()
}
</script>

<template>
  <Modal :title="name" icon="film" :width="932" @close="close">
    <div data-testid="media-preview-dialog">
      <MediaPlayer v-if="media && media.kind !== 'text' && media.kind !== 'shape'" ref="player" :media-id="media.id" :name="name" :kind="media.kind" :has-proxy="!!media.proxy" max-height="65vh">
        <template #actions>
          <button class="btn" title="Abrir en una ventana aparte (se puede arrastrar fuera de la ventana principal)" data-testid="media-preview-popout" @click="popOut"><Icon name="popout" :size="13" /> Ventana aparte</button>
          <button class="btn primary" data-testid="media-preview-insert" @click="insertMenu"><Icon name="plus" :size="13" /> Insertar <Icon name="down" :size="11" /></button>
        </template>
      </MediaPlayer>
    </div>
  </Modal>
</template>

<style scoped>
.btn { display: inline-flex; align-items: center; gap: 6px; }
</style>
