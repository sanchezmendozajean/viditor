<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { MediaItem } from '@shared/project-schema'
import { useProjectStore } from '@/stores/project'
import { useUiStore } from '@/stores/ui'
import { useTimelineStore } from '@/stores/timeline'
import { generatedLabel, isGeneratedKind, type GeneratedKind } from '@shared/generated'
import Panel from '../components/Panel.vue'
import Icon from '../components/Icon.vue'
import { insertMenuItems } from '../components/insert-menu'

defineProps<{ tabs?: { id: string; label: string }[]; modelValue?: string }>()
defineEmits<{ 'update:modelValue': [id: string] }>()
const project = useProjectStore()
const ui = useUiStore()
const tl = useTimelineStore()
const view = ref<'grid' | 'list'>('grid')
const query = ref('')
const dragOver = ref(false)
const currentBin = ref<string | null>(null)
const selected = ref<string[]>([])
const renaming = ref<string | null>(null)
const draft = ref('')
const renameInput = ref<HTMLInputElement[] | HTMLInputElement | null>(null)

/** Orden alfabético natural (sin distinguir mayúsculas ni acentos; "Clip 2" antes que "Clip 10"). */
const byName = (a: string, b: string): number => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' })
const bins = computed(() => (project.project?.bins ?? []).filter((b) => b.parentId === currentBin.value).sort((a, b) => byName(a.name, b.name)))
const items = computed(() =>
  (project.project?.media ?? [])
    .filter((m) => m.binId === currentBin.value && fileName(m).toLowerCase().includes(query.value.toLowerCase()))
    .sort((a, b) => byName(fileName(a), fileName(b)))
)
/** Archivos que se están copiando/moviendo a esta bandeja (según el filtro de búsqueda). */
const pending = computed(() => project.pendingImports.filter((p) => p.binId === currentBin.value && p.name.toLowerCase().includes(query.value.toLowerCase())).sort((a, b) => byName(a.name, b.name)))
function cancelPending(id: string): void {
  window.viditor.media.cancelImport(id)
}
const breadcrumb = computed(() => {
  const out: { id: string | null; name: string }[] = []
  let id = currentBin.value
  while (id) {
    const b = project.project?.bins.find((x) => x.id === id)
    if (!b) break
    out.unshift({ id: b.id, name: b.name })
    id = b.parentId
  }
  return out
})

function fileName(m: MediaItem): string {
  if (isGeneratedKind(m.kind)) return m.name ?? generatedLabel(m.kind)
  return m.path.split('/').pop() ?? m.path
}

// ───── Texto y formas ─────
async function addGenerated(kind: GeneratedKind): Promise<void> {
  const text = kind === 'text'
  const where = await ui.askPaste({
    title: text ? 'Insertar texto' : 'Insertar rectángulo',
    intro: `Se creará un ${text ? 'recurso de texto' : 'rectángulo'} de 1 segundo. ¿Dónde insertarlo?`,
    confirm: 'Insertar',
    icon: text ? 'text' : 'rectangle'
  })
  if (!where) return
  if (!tl.addGenerated(kind, where, currentBin.value)) ui.showError('No se pudo insertar: no hay una pista de video disponible (desbloquéala o selecciona un clip).')
}
/** Guarda la imagen del portapapeles (p. ej. una captura) como archivo del proyecto y la agrega a los recursos. */
async function importClipboardImage(): Promise<void> {
  const r = await window.viditor.clipboard.saveImage()
  if (!r.ok) return ui.showError(r.error)
  const added = await project.importPaths([r.value.path])
  if (added.length) selected.value = added.map((m) => m.id)
}
function onAddMenu(e: MouseEvent): void {
  ui.openMenu(e, [
    { label: 'Texto', icon: 'text', action: () => void addGenerated('text') },
    { label: 'Rectángulo', icon: 'rectangle', action: () => void addGenerated('shape') },
    { label: '', separator: true },
    { label: 'Imagen desde el portapapeles', icon: 'image', action: () => void importClipboardImage() }
  ])
}

// ───── Selección y renombrado (F2) ─────
/** Nombre sin la extensión (el último punto, salvo archivos que empiezan por punto). */
function stemOf(file: string): string {
  const i = file.lastIndexOf('.')
  return i > 0 ? file.slice(0, i) : file
}
/** Último recurso pulsado sin Mayús: origen del rango de la selección con Mayús+clic. */
const anchor = ref<string | null>(null)
function select(e: MouseEvent, m: MediaItem): void {
  if (e.shiftKey && anchor.value) {
    // Rango entre el ancla y este recurso, en el orden visible (cuadrícula o lista); con Ctrl se suma a la selección actual
    const ids = items.value.map((x) => x.id)
    const a = ids.indexOf(anchor.value)
    const b = ids.indexOf(m.id)
    if (a >= 0 && b >= 0) {
      const range = ids.slice(Math.min(a, b), Math.max(a, b) + 1)
      selected.value = e.ctrlKey || e.metaKey ? [...new Set([...selected.value, ...range])] : range
      return
    }
  }
  anchor.value = m.id
  if (e.ctrlKey || e.metaKey) selected.value = selected.value.includes(m.id) ? selected.value.filter((x) => x !== m.id) : [...selected.value, m.id]
  else selected.value = [m.id]
}
function clearSelection(e: MouseEvent): void {
  if (!(e.target as HTMLElement).closest('[data-media-id]')) selected.value = []
}
async function startRename(m: MediaItem): Promise<void> {
  selected.value = [m.id]
  draft.value = stemOf(fileName(m)) // se edita sin extensión: se conserva siempre
  renaming.value = m.id
  await nextTick()
  const el = Array.isArray(renameInput.value) ? renameInput.value[0] : renameInput.value
  el?.focus()
  el?.select()
}
function commitRename(): void {
  const id = renaming.value
  if (!id) return
  renaming.value = null
  void project.renameMedia(id, draft.value)
}
function onKey(e: KeyboardEvent): void {
  if (renaming.value || (e.target as HTMLElement).tagName === 'INPUT') return
  if (e.key === 'Delete' && selected.value.length) {
    // Supr con recursos seleccionados: elimina los recursos (y no llega al atajo global que borra clips)
    e.preventDefault()
    e.stopPropagation()
    void deleteSelected()
    return
  }
  if (e.key === 'F2' && selected.value.length === 1) {
    const m = project.project?.media.find((x) => x.id === selected.value[0])
    if (m) {
      e.preventDefault()
      void startRename(m)
    }
  }
}
function duration(m: MediaItem): string {
  if (m.kind === 'image' || isGeneratedKind(m.kind) || !m.probe) return ''
  const s = Math.round(m.probe.duration)
  const mm = Math.floor(s / 60)
  return `${mm}:${String(s % 60).padStart(2, '0')}`
}
function resolution(m: MediaItem): string {
  return m.probe?.width ? `${m.probe.width}×${m.probe.height}` : '—'
}
function fps(m: MediaItem): string {
  const f = m.probe?.fps
  return f ? String(Math.round((f.num / f.den) * 100) / 100) : '—'
}
function thumb(m: MediaItem): string {
  return `${window.viditor.media.thumbnailUrl(m.id)}?v=${ui.thumbVersion[m.id] ?? 0}`
}
function isMissing(m: MediaItem): boolean {
  return project.missing.includes(m.id)
}
function badge(m: MediaItem): { icon: 'folder' | 'link' | 'alert'; title: string } {
  if (isMissing(m)) return { icon: 'alert', title: 'Archivo faltante' }
  return m.storage === 'project' ? { icon: 'folder', title: 'Dentro del proyecto' } : { icon: 'link', title: 'Referencia externa' }
}
function kindIcon(m: MediaItem): 'text' | 'rectangle' | 'music' {
  return m.kind === 'text' ? 'text' : m.kind === 'shape' ? 'rectangle' : 'music'
}
function showLoaded(e: Event): void {
  ;(e.target as HTMLElement).style.visibility = ''
}
function hideBroken(e: Event): void {
  ;(e.target as HTMLElement).style.visibility = 'hidden'
}

function onDragStart(e: DragEvent, m: MediaItem): void {
  ui.dragMediaId = m.id
  e.dataTransfer?.setData('application/x-viditor-media', m.id)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy'
}
function preview(m: MediaItem): void {
  if (isGeneratedKind(m.kind)) return // no hay archivo que previsualizar: se edita en el Inspector al colocarlo
  if (isMissing(m)) void project.relink(m.id)
  else if (m.kind === 'video' || m.kind === 'audio' || m.kind === 'image') {
    // La previsualización siempre se abre en una ventana aparte (se puede arrastrar fuera de la ventana principal)
    window.viditor.preview.open({ mediaId: m.id, name: fileName(m), kind: m.kind, proxy: !!m.proxy, time: 0 })
  }
}

function onMenu(e: MouseEvent, m: MediaItem): void {
  const inProject = m.storage === 'project'
  if (!selected.value.includes(m.id)) selected.value = [m.id]
  if (selected.value.length > 1) {
    // Varios recursos: solo se ofrece eliminarlos todos
    ui.openMenu(e, [{ label: `Eliminar ${selected.value.length} recursos`, icon: 'trash', shortcut: 'Supr', action: () => void deleteSelected() }])
    return
  }
  ui.openMenu(e, [
    ...(isMissing(m) ? [] : [...insertMenuItems(m.id), { label: '', separator: true } as const]),
    { label: 'Renombrar', icon: 'pencil', shortcut: 'F2', action: () => void startRename(m) },
    { label: '', separator: true },
    isGeneratedKind(m.kind)
      ? { label: 'Eliminar', icon: 'trash', action: () => void project.removeMedia(m.id, false) }
      : inProject
        ? { label: 'Eliminar', icon: 'trash', action: () => void confirmDelete(m) }
        : { label: 'Quitar referencia', icon: 'unlink', action: () => void project.removeMedia(m.id, false) }
  ])
}
async function confirmDelete(m: MediaItem): Promise<void> {
  if (await ui.askDeleteMedia([fileName(m)])) await project.removeMedia(m.id, true)
}

/** Elimina todos los recursos seleccionados tras confirmar en el modal (que separa lo que se borra del disco de lo que solo se quita). */
async function deleteSelected(): Promise<void> {
  const list = (project.project?.media ?? []).filter((m) => selected.value.includes(m.id))
  if (!list.length) return
  const files = list.filter((m) => m.storage === 'project' && !isGeneratedKind(m.kind)).map(fileName)
  const others = list.filter((m) => m.storage !== 'project' || isGeneratedKind(m.kind)).map(fileName)
  if (!(await ui.askDeleteMedia(files, others))) return
  await project.removeMediaMany(list.map((m) => m.id))
  selected.value = []
}

function onDrop(e: DragEvent): void {
  dragOver.value = false
  const files = Array.from(e.dataTransfer?.files ?? [])
  const paths = files.map((f) => window.viditor.media.pathForFile(f)).filter(Boolean)
  void project.importPaths(paths)
}
</script>

<template>
  <Panel title="Recursos" help="import" :tabs="tabs" :model-value="modelValue" @update:model-value="$emit('update:modelValue', $event)">
    <div class="wrap" data-testid="project-panel" tabindex="0" :class="{ over: dragOver }" @keydown="onKey" @click="clearSelection" @dragover.prevent="dragOver = true" @dragleave="dragOver = false" @drop.prevent="onDrop">
      <div class="bar">
        <div class="search"><Icon name="search" :size="13" /><input v-model="query" type="text" placeholder="Buscar" /></div>
        <button class="icon-btn" title="Cuadrícula" :class="{ on: view === 'grid' }" @click="view = 'grid'"><Icon name="grid" :size="14" /></button>
        <button class="icon-btn" title="Lista" :class="{ on: view === 'list' }" @click="view = 'list'"><Icon name="list" :size="14" /></button>
        <button class="icon-btn" title="Importar (Ctrl+I)" data-testid="import-btn" @click="project.importWithDialog()"><Icon name="download" :size="14" /></button>
        <button class="icon-btn" title="Agregar texto o forma" data-testid="add-generated-btn" @click.stop="onAddMenu"><Icon name="plus" :size="14" /></button>
      </div>
      <div class="scroll">
      <div v-if="breadcrumb.length" class="crumbs">
        <a @click="currentBin = null">Raíz</a>
        <template v-for="c in breadcrumb" :key="c.id ?? 'root'"> / <a @click="currentBin = c.id">{{ c.name }}</a></template>
      </div>

      <div v-if="project.missing.length" class="warn" data-testid="missing-banner">
        <Icon name="alert" :size="13" /> Faltan {{ project.missing.length }} archivo(s) de medios.
        <a @click="project.relink(project.missing[0] as string)">Revincular…</a>
      </div>

      <div v-if="bins.length === 0 && items.length === 0 && pending.length === 0" class="empty" data-testid="media-empty">
        <Icon name="download" :size="28" />
        <p>Arrastra videos, audio o imágenes aquí<br /><span class="dim">o usa Archivo › Importar…</span></p>
      </div>

      <div v-else-if="view === 'grid'" class="grid">
        <div v-for="b in bins" :key="b.id" class="card bin" @dblclick="currentBin = b.id">
          <Icon name="folder" :size="36" /><span class="name">{{ b.name }}</span>
        </div>
        <div v-for="p in pending" :key="p.id" class="card pending" data-testid="media-pending" :title="`${p.name}\nCopiando al proyecto…`">
          <div class="thumb">
            <Icon name="loader" :size="26" class="spin" />
            <button class="cancel" data-testid="cancel-import" title="Cancelar" @click.stop="cancelPending(p.id)"><Icon name="x" :size="12" /></button>
          </div>
          <span class="name">{{ p.name }}</span>
        </div>
        <div v-for="m in items" :key="m.id" class="card" :class="{ sel: selected.includes(m.id) }" :data-media-id="m.id" data-testid="media-item" :title="`${m.path}\nDoble clic: previsualizar`" draggable="true" @dragstart="onDragStart($event, m)" @dragend="ui.dragMediaId = null" @click="select($event, m)" @dblclick="preview(m)" @contextmenu="onMenu($event, m)">
          <div class="thumb" :class="{ checker: m.kind === 'image' }">
            <img v-if="m.kind === 'video' || m.kind === 'image'" :src="thumb(m)" alt="" draggable="false" @error="hideBroken" @load="showLoaded" />
            <Icon v-else :name="kindIcon(m)" :size="28" />
            <span v-if="!isGeneratedKind(m.kind)" class="badge" :class="{ missing: isMissing(m) }" :title="badge(m).title"><Icon :name="badge(m).icon" :size="12" /></span>
            <button v-if="isMissing(m)" class="relink" data-testid="relink" title="Localizar el archivo" @click.stop="project.relink(m.id)" @dblclick.stop>Revincular…</button>
            <span class="dur mono">{{ duration(m) }}</span>
          </div>
          <input v-if="renaming === m.id" ref="renameInput" v-model="draft" class="rename" type="text" data-testid="rename-input" @click.stop @dblclick.stop @pointerdown.stop @keydown.enter.prevent="commitRename" @keydown.esc.prevent="renaming = null" @blur="commitRename" />
          <span v-else class="name">{{ fileName(m) }}</span>
        </div>
      </div>

      <table v-else class="list">
        <thead><tr><th>Nombre</th><th>Duración</th><th>Resolución</th><th>fps</th><th>Códec</th><th>Ubicación</th></tr></thead>
        <tbody>
          <tr v-for="b in bins" :key="b.id" @dblclick="currentBin = b.id"><td colspan="6"><Icon name="folder" :size="13" /> {{ b.name }}</td></tr>
          <tr v-for="p in pending" :key="p.id" class="pending" data-testid="media-pending">
            <td colspan="6"><Icon name="loader" :size="12" class="spin" /> {{ p.name }} <span class="dim">Copiando…</span>
              <button class="cancel inline" data-testid="cancel-import" title="Cancelar" @click.stop="cancelPending(p.id)"><Icon name="x" :size="11" /></button></td>
          </tr>
          <tr v-for="m in items" :key="m.id" :class="{ sel: selected.includes(m.id) }" :data-media-id="m.id" data-testid="media-row" draggable="true" @dragstart="onDragStart($event, m)" @dragend="ui.dragMediaId = null" @click="select($event, m)" @dblclick="preview(m)" @contextmenu="onMenu($event, m)">
            <td><Icon :name="isGeneratedKind(m.kind) ? kindIcon(m) : badge(m).icon" :size="12" />
              <input v-if="renaming === m.id" ref="renameInput" v-model="draft" class="rename" type="text" @click.stop @dblclick.stop @keydown.enter.prevent="commitRename" @keydown.esc.prevent="renaming = null" @blur="commitRename" />
              <template v-else>{{ fileName(m) }}</template> <button v-if="isMissing(m)" class="relink inline" data-testid="relink" @click.stop="project.relink(m.id)">Revincular…</button></td>
            <td class="mono">{{ duration(m) }}</td><td>{{ resolution(m) }}</td><td>{{ fps(m) }}</td>
            <td>{{ m.probe?.videoCodec ?? m.probe?.audioCodec ?? '—' }}</td><td class="dim">{{ m.storage === 'project' ? 'Proyecto' : m.path }}</td>
          </tr>
        </tbody>
      </table>
      </div>
    </div>
  </Panel>
</template>

<style scoped>
/* La barra de filtros queda fuera del scroll: solo `.scroll` se desplaza, y su barra no llega hasta la barra de filtros */
.wrap { position: absolute; inset: 0; display: flex; flex-direction: column; user-select: none; }
.wrap input { user-select: text; }
.wrap.over { outline: 2px dashed var(--accent); outline-offset: -4px; }
.scroll { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
.bar { flex: none; display: flex; gap: 2px; padding: 4px; align-items: center; background: var(--bg-panel); border-bottom: 1px solid var(--border); }
.search { flex: 1; display: flex; align-items: center; gap: 4px; background: var(--bg-input); border: 1px solid var(--border-subtle); border-radius: var(--radius); padding-left: 6px; }
.search input { flex: 1; min-width: 0; background: none; border: 0; padding: 3px 4px; font-size: 11px; }
.icon-btn.on { color: var(--accent); }
.warn { margin: 0 6px 4px; padding: 4px 8px; border: 1px solid var(--danger); border-radius: var(--radius); color: var(--text); display: flex; gap: 6px; align-items: center; }
.warn a { margin-left: auto; color: var(--accent); cursor: pointer; }
.crumbs { padding: 0 8px 4px; color: var(--text-dim); }
.crumbs a { cursor: pointer; color: var(--accent); }
.empty { flex: 1; display: grid; place-content: center; justify-items: center; text-align: center; color: var(--text-dim); gap: 4px; padding: 24px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 8px; padding: 6px 8px; }
.card { display: flex; flex-direction: column; gap: 3px; padding: 3px; border-radius: var(--radius); }
.card:hover { background: var(--bg-hover); }
.card.sel { background: var(--bg-hover); outline: 1px solid var(--accent); outline-offset: -1px; }
.wrap:focus { outline: none; }
.rename { width: 100%; min-width: 0; font-size: 10px; padding: 0 2px; }
.list tbody tr.sel { background: var(--bg-hover); outline: 1px solid var(--accent); outline-offset: -1px; }
.card.bin { align-items: center; justify-content: center; min-height: 80px; color: var(--text-dim); cursor: pointer; }
.thumb { position: relative; aspect-ratio: 16 / 9; background: #111; display: grid; place-items: center; color: var(--clip-audio); overflow: hidden; }
.thumb.checker { background-color: #ffffff; background-image: conic-gradient(#c8c8c8 25%, transparent 0 50%, #c8c8c8 0 75%, transparent 0); background-size: 12px 12px; }
.thumb img { width: 100%; height: 100%; object-fit: contain; position: absolute; inset: 0; }
.badge { position: absolute; left: 3px; top: 3px; color: #fff; background: #000a; border-radius: 2px; padding: 1px 2px; display: flex; }
.badge.missing { background: var(--danger); }
.relink { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); background: var(--danger); color: #fff; border: 0; border-radius: var(--radius); padding: 2px 8px; font-size: 10px; cursor: pointer; white-space: nowrap; }
.relink.inline { position: static; transform: none; margin-left: 6px; }
.card.pending { opacity: .75; cursor: default; }
.card.pending:hover { background: none; }
.pending .thumb { color: var(--accent); }
.spin { animation: vd-spin 1s linear infinite; }
@keyframes vd-spin { to { transform: rotate(360deg); } }
.cancel { position: absolute; right: 3px; top: 3px; display: flex; padding: 2px; background: #000b; color: #fff; border: 0; border-radius: 2px; cursor: pointer; }
.cancel:hover { background: var(--danger); }
.cancel.inline { position: static; display: inline-flex; margin-left: 6px; vertical-align: middle; }
.dur { position: absolute; right: 3px; bottom: 3px; font-size: 10px; background: #000b; padding: 0 3px; border-radius: 2px; }
.name { font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.list { width: 100%; border-collapse: collapse; font-size: 10px; }
.list th { text-align: left; color: var(--text-dim); font-weight: 400; padding: 3px 8px; border-bottom: 1px solid var(--border); }
.list td { padding: 3px 8px; white-space: nowrap; max-width: 200px; overflow: hidden; text-overflow: ellipsis; }
.list tbody tr:hover { background: var(--bg-hover); }
</style>
