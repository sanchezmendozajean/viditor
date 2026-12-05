<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue'
import { useProjectStore } from '@/stores/project'
import { useUiStore } from '@/stores/ui'
import { useTransitionsStore } from '@/stores/transitions'
import { useExportStore } from '@/stores/export'
import { useTimelineStore } from '@/stores/timeline'
import TitleBar from './components/TitleBar.vue'
import StatusBar from './components/StatusBar.vue'
import StartScreen from './StartScreen.vue'
import EditorLayout from './EditorLayout.vue'
import NewProjectDialog from './dialogs/NewProjectDialog.vue'
import ImportDialog from './dialogs/ImportDialog.vue'
import DeleteMediaDialog from './dialogs/DeleteMediaDialog.vue'
import PasteDialog from './dialogs/PasteDialog.vue'
import MediaPreviewDialog from './dialogs/MediaPreviewDialog.vue'
import CloseConfirmDialog from './dialogs/CloseConfirmDialog.vue'
import ContextMenu from './components/ContextMenu.vue'
import { handleKey } from './commands'
import CommandPalette from './dialogs/CommandPalette.vue'
import PreferencesDialog from './dialogs/PreferencesDialog.vue'
import { useAppPrefs } from '@/stores/prefs'

const project = useProjectStore()
const ui = useUiStore()
let offTask: (() => void) | undefined
let offProxy: (() => void) | undefined
let offOpenFile: (() => void) | undefined
let offClose: (() => void) | undefined
let offInsert: (() => void) | undefined
let toastTimer: ReturnType<typeof setTimeout> | undefined

function onKey(e: KeyboardEvent): void {
  if (handleKey(e)) e.preventDefault()
}
// Soltar archivos fuera de una zona de destino no debe navegar a ellos.
const stopDrop = (e: DragEvent): void => e.preventDefault()

onMounted(() => {
  void useTransitionsStore().start()
  useExportStore().listen()
  void useAppPrefs().load()
  // Abrir un .vdproj desde el explorador (doble clic / asociación de archivo)
  void window.viditor.app.takePendingFile().then((f) => { if (f) void project.open(f) })
  offOpenFile = window.viditor.app.onOpenFile((f) => void project.open(f))
  offTask = window.viditor.media.onTask((t) => ui.onTask(t))
  // Un proxy H.264 terminó: el medio pasa a reproducirse desde él (el original no se toca).
  offProxy = window.viditor.media.onProxyReady(({ mediaId, path }) => {
    // Metadato de caché: no cuenta como modificación del proyecto (se guarda con el siguiente guardado)
    const m = project.project?.media.find((x) => x.id === mediaId)
    if (m) m.proxy = path
  })
  // Cerrar la ventana: si hay cambios sin guardar se pregunta antes
  offClose = window.viditor.window.onCloseRequested(() => {
    if (project.isOpen && project.dirty) ui.closeAsk = true
    else window.viditor.window.forceClose()
  })
  // Insertar desde una ventana de previsualización independiente
  offInsert = window.viditor.preview.onInsertRequest(({ mediaId, where }) => void useTimelineStore().addMediaAt(mediaId, where))
  window.addEventListener('keydown', onKey)
  window.addEventListener('dragover', stopDrop)
  window.addEventListener('drop', stopDrop)
})
onUnmounted(() => {
  offTask?.()
  offProxy?.()
  offOpenFile?.()
  offClose?.()
  offInsert?.()
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('dragover', stopDrop)
  window.removeEventListener('drop', stopDrop)
})
watch(
  () => ui.toast,
  (t) => {
    clearTimeout(toastTimer)
    if (t) toastTimer = setTimeout(() => (ui.toast = null), 6000)
  }
)
</script>

<template>
  <div class="shell">
    <TitleBar />
    <EditorLayout v-if="project.isOpen" />
    <StartScreen v-else />
    <StatusBar />
    <NewProjectDialog v-if="ui.newProjectOpen" />
    <ImportDialog v-if="ui.importAsk" />
    <DeleteMediaDialog v-if="ui.deleteAsk" />
    <PasteDialog v-if="ui.pasteAsk" />
    <MediaPreviewDialog v-if="ui.previewMediaId" />
    <CloseConfirmDialog v-if="ui.closeAsk" />
    <CommandPalette v-if="ui.paletteOpen" />
    <PreferencesDialog v-if="ui.prefsOpen" />
    <ContextMenu />
    <div v-if="ui.toast" class="toast" :class="ui.toast.kind" role="alert" data-testid="toast" @click="ui.toast = null">{{ ui.toast.text }}</div>
  </div>
</template>

<style scoped>
.shell { height: 100%; display: flex; flex-direction: column; }
.toast { position: fixed; right: 16px; bottom: 34px; max-width: 460px; padding: 10px 14px; border-radius: 4px; background: var(--bg-panel-header); border: 1px solid var(--border-subtle); border-left: 3px solid var(--accent); box-shadow: 0 6px 20px #000a; z-index: 200; cursor: pointer; font-size: 12px; user-select: text; }
.toast.error { border-left-color: var(--danger); }
</style>
