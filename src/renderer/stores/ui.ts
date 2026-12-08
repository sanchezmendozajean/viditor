import { defineStore } from 'pinia'
import type { BackgroundTask } from '@shared/ipc'
import type { ImportMode } from '@shared/project-schema'
import type { IconName } from '@/app/components/Icon.vue'

export type WorkspaceId = 'edit' | 'transitions' | 'audio' | 'export'

export const WORKSPACES: { id: WorkspaceId; label: string }[] = [
  { id: 'edit', label: 'Edición' },
  { id: 'transitions', label: 'Transiciones' },
  { id: 'audio', label: 'Audio' },
  { id: 'export', label: 'Exportar' }
]

export interface MenuEntry {
  label: string
  /** Icono a la izquierda de la opción (siempre que exista uno adecuado). */
  icon?: IconName
  shortcut?: string
  disabled?: boolean
  separator?: boolean
  action?: () => void
}

export interface ImportChoice {
  mode: Exclude<ImportMode, 'ask'>
  remember: boolean
}

export const useUiStore = defineStore('ui', {
  state: () => ({
    workspace: 'edit' as WorkspaceId,
    newProjectOpen: false,
    paletteOpen: false,
    prefsOpen: false,
    importAsk: null as { count: number; resolve: (c: ImportChoice | null) => void } | null,
    /** Pregunta al cerrar la ventana con cambios sin guardar */
    closeAsk: false,
    /** Medio que se previsualiza en el modal (doble clic en el panel Recursos) */
    /** Pregunta dónde pegar los clips copiados */
    pasteAsk: null as { resolve: (where: 'playhead' | 'selection' | 'end' | null) => void; title?: string; intro?: string; confirm?: string; icon?: 'paste' | 'text' | 'rectangle' } | null,
    deleteAsk: null as { files: string[]; others: string[]; resolve: (ok: boolean) => void } | null,
    tasks: [] as BackgroundTask[],
    /** Se incrementa cuando termina una miniatura para refrescar las <img>. */
    thumbVersion: {} as Record<string, number>,
    toast: null as { text: string; kind: 'error' | 'info' } | null,
    maximized: false,
    /** Medio arrastrado desde el panel Proyecto hacia la línea de tiempo. */
    dragMediaId: null as string | null,
    /** Transición arrastrada desde el panel Transiciones (ref) */
    dragTransitionRef: null as string | null,
    /** Ventana flotante de pausas del clip seleccionado, y su posición (px desde la esquina superior izquierda) */
    holdsOpen: false,
    holdsPos: { x: -1, y: -1 },
    contextMenu: null as { x: number; y: number; items: MenuEntry[] } | null
  }),
  actions: {
    openMenu(e: MouseEvent, items: MenuEntry[]): void {
      e.preventDefault()
      this.contextMenu = { x: e.clientX, y: e.clientY, items }
    },
    showError(text: string): void {
      this.toast = { text, kind: 'error' }
    },
    showInfo(text: string): void {
      this.toast = { text, kind: 'info' }
    },
    askImportChoice(count: number): Promise<ImportChoice | null> {
      return new Promise((resolve) => {
        this.importAsk = {
          count,
          resolve: (c) => {
            this.importAsk = null
            resolve(c)
          }
        }
      })
    },
    /** Pregunta dónde colocar (pegar o insertar un texto/forma): mismas tres opciones que «Insertar» un clip. */
    askPaste(opts: { title?: string; intro?: string; confirm?: string; icon?: 'paste' | 'text' | 'rectangle' } = {}): Promise<'playhead' | 'selection' | 'end' | null> {
      return new Promise((resolve) => {
        this.pasteAsk = {
          ...opts,
          resolve: (w) => {
            this.pasteAsk = null
            resolve(w)
          }
        }
      })
    },
    /** `files`: archivos del proyecto que se borrarán del disco; `others`: referencias externas, textos y formas que solo se quitan. */
    askDeleteMedia(files: string[], others: string[] = []): Promise<boolean> {
      return new Promise((resolve) => {
        this.deleteAsk = {
          files,
          others,
          resolve: (ok) => {
            this.deleteAsk = null
            resolve(ok)
          }
        }
      })
    },
    bumpThumbs(ids: string[]): void {
      for (const id of ids) this.thumbVersion[id] = (this.thumbVersion[id] ?? 0) + 1
    },
    onTask(task: BackgroundTask): void {
      const i = this.tasks.findIndex((t) => t.id === task.id)
      if (i >= 0) this.tasks[i] = task
      else this.tasks.push(task)
      if (task.id.startsWith('thumb:') && task.done && !task.error) {
        const mediaId = task.id.slice('thumb:'.length)
        this.thumbVersion[mediaId] = (this.thumbVersion[mediaId] ?? 0) + 1
      }
      if (task.done) setTimeout(() => (this.tasks = this.tasks.filter((t) => t.id !== task.id)), 2500)
    }
  }
})
