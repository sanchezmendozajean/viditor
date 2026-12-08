import type { DecodedFrame, DecodeRequest, ExportCapabilities, ExportJobData, ExportOptions, ExportProgress } from './export-model'
import type { AudioMode } from './transition-model'
import type { Prefs } from './prefs-schema'
import type { ImportMode, MediaBin, MediaItem, Project, ProjectSettings } from './project-schema'

export interface RecentProject {
  path: string
  name: string
  openedAt: number
}

export interface NewProjectRequest {
  name: string
  parentDir: string
  settings: ProjectSettings
}

export interface OpenedProject {
  /** Ruta absoluta del .vdproj */
  file: string
  /** Carpeta del proyecto */
  dir: string
  project: Project
  /** IDs de medios cuyo archivo no existe */
  missing: string[]
}

export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: string }

export interface ImportRequest {
  paths: string[]
  mode: Exclude<ImportMode, 'ask'>
  /** Rutas (como en el .vdproj) de los medios ya importados, para no duplicar. */
  existingPaths: string[]
}

/** Eventos de main → renderer durante una importación con copia/traslado de archivos. */
export type ImportEvent =
  | { type: 'start'; files: { id: string; name: string; binId: string | null; kind: MediaItem['kind'] }[]; bins: MediaBin[] }
  /** El archivo terminó (item) o se descartó (cancelado/error: sin item). */
  | { type: 'file'; id: string; item?: MediaItem }

export interface ImportPlan {
  /** Cantidad de archivos soportados tras expandir carpetas */
  count: number
  /** Archivos fuera de la carpeta del proyecto (los únicos que requieren elegir dejar/copiar/mover) */
  outsideCount: number
}

export interface ImportResult {
  media: MediaItem[]
  bins: MediaBin[]
  skipped: string[]
}

/** Medio revinculado: nueva ruta tal como se guarda en el proyecto */
export interface RelinkedMedia {
  id: string
  path: string
  storage: 'project' | 'external'
}

export interface Waveform {
  perSecond: number
  peaks: number[]
}

export type TransitionOrigin = 'builtin' | 'user' | 'project'

/** Un archivo .js de transición descubierto por el registro (el código lo evalúa el worker del renderer). */
export interface TransitionFile {
  /** builtin:id · user:id · project:id */
  ref: string
  /** Nombre del archivo sin .js; debe coincidir con meta.id */
  id: string
  origin: TransitionOrigin
  path: string
  source: string
  readOnly: boolean
  mtime: number
}

export interface BackgroundTask {
  id: string
  label: string
  progress: number | null
  done: boolean
  error?: string
}

/** Contrato del puente `window.viditor` expuesto por el preload. */
/** Datos para abrir un medio en la ventana de previsualización independiente. */
export interface PreviewWindowRequest {
  mediaId: string
  name: string
  kind: 'video' | 'audio' | 'image'
  /** Hay un proxy al que recurrir si el original no se puede reproducir */
  proxy: boolean
  /** Segundo desde el que seguir reproduciendo */
  time: number
}
export type InsertWhere = 'playhead' | 'selection' | 'end'

export interface ViditorApi {
  platform: string
  window: {
    minimize(): void
    toggleMaximize(): void
    close(): void
    /** Se pidió cerrar la ventana (botón, Alt+F4, «Salir»): hay que confirmar y luego llamar a `forceClose`. */
    onCloseRequested(cb: () => void): () => void
    /** Cierra la ventana sin volver a preguntar. */
    forceClose(): void
    onMaximizedChange(cb: (maximized: boolean) => void): () => void
  }
  preview: {
    /** Abre (o enfoca) la ventana de previsualización de un medio, que se puede arrastrar fuera de la ventana principal. */
    open(req: PreviewWindowRequest): void
    /** Desde la ventana de previsualización: pide a la ventana principal insertar el medio en la línea de tiempo. */
    insert(mediaId: string, where: InsertWhere): void
    /** En la ventana principal: se pidió insertar un medio desde una ventana de previsualización. */
    onInsertRequest(cb: (e: { mediaId: string; where: InsertWhere }) => void): () => void
  }
  dialogs: {
    chooseDirectory(defaultPath?: string): Promise<string | null>
    chooseProjectFile(): Promise<string | null>
    chooseMediaFiles(): Promise<string[]>
  }
  project: {
    /** Abre la carpeta del proyecto en el explorador de archivos del sistema. */
    openFolder(): void
    defaultParentDir(): Promise<string>
    recents(): Promise<RecentProject[]>
    removeRecent(path: string): Promise<RecentProject[]>
    create(req: NewProjectRequest): Promise<IpcResult<OpenedProject>>
    open(file: string): Promise<IpcResult<OpenedProject>>
    save(project: Project): Promise<IpcResult<{ savedAt: number }>>
    autosave(project: Project): Promise<IpcResult<{ savedAt: number }>>
    close(): Promise<void>
  }
  /** Portapapeles del sistema (el renderer no tiene permiso directo). */
  clipboard: {
    writeText(text: string): void
    readText(): Promise<string>
    /** Guarda como PNG, en la carpeta `media/` del proyecto, la imagen del portapapeles (p. ej. una captura de pantalla). Devuelve su ruta absoluta. */
    saveImage(): Promise<IpcResult<{ path: string }>>
  }
  media: {
    plan(paths: string[]): Promise<IpcResult<ImportPlan>>
    import(req: ImportRequest): Promise<IpcResult<ImportResult>>
    /** Cancela la copia/traslado de un archivo en curso (id de `ImportEvent`). El original no se toca. */
    cancelImport(fileId: string): void
    onImportEvent(cb: (e: ImportEvent) => void): () => void
    /** URL (protocolo viditor-media://) de la miniatura de un medio. */
    thumbnailUrl(mediaId: string): string
    /** Ruta absoluta de un File soltado (drag & drop). */
    pathForFile(file: File): string
    /** Picos de forma de onda (caché en .viditor/cache/waveforms). */
    waveform(mediaId: string, path: string): Promise<IpcResult<Waveform>>
    /** Muestra el archivo del medio en el explorador del sistema. */
    reveal(path: string): void
    /** Renombra el archivo en disco conservando su extensión; devuelve la nueva ruta tal como se guarda en el proyecto. */
    renameFile(mediaId: string, path: string, newName: string): Promise<IpcResult<{ path: string }>>
    /** Borra físicamente del disco un archivo que está dentro de la carpeta del proyecto (y su caché). Irrecuperable. */
    deleteFile(mediaId: string, path: string): Promise<IpcResult<null>>
    /** Pide localizar el archivo de `target`; revincula también los demás faltantes que estén en esa carpeta. null = cancelado */
    relink(target: { id: string; path: string }, missing: { id: string; path: string }[]): Promise<IpcResult<RelinkedMedia[] | null>>
    onTask(cb: (task: BackgroundTask) => void): () => void
    /** Un proxy H.264 terminó de generarse (ruta relativa al proyecto). */
    onProxyReady(cb: (e: { mediaId: string; path: string }) => void): () => void
    /** URL de reproducción de un medio: original o su proxy. */
    sourceUrl(mediaId: string, proxy: boolean): string
  }
  transitions: {
    list(): Promise<TransitionFile[]>
    save(ref: string, source: string): Promise<IpcResult<null>>
    /** Nueva transición del usuario desde la plantilla */
    create(): Promise<IpcResult<TransitionFile>>
    /** Copia una transición (p. ej. integrada) a la carpeta del usuario para poder editarla */
    duplicate(ref: string): Promise<IpcResult<TransitionFile>>
    copyToProject(ref: string): Promise<IpcResult<TransitionFile>>
    openFolder(origin: TransitionOrigin): void
    /** Cambios en disco (recarga en caliente) */
    onChanged(cb: (list: TransitionFile[]) => void): () => void
  }
  help: {
    open(topic?: string): void
  }
  export: {
    capabilities(): Promise<ExportCapabilities>
    defaultOutput(name: string, ext: string): Promise<string>
    chooseOutput(defaultPath: string, ext: string): Promise<string | null>
    start(project: Project, options: ExportOptions): Promise<IpcResult<{ jobId: string }>>
    cancel(jobId: string): void
    onProgress(cb: (p: ExportProgress) => void): () => void
    /** Muestra el archivo en el explorador */
    reveal(path: string): void
    /** Abre el archivo con el reproductor del sistema */
    open(path: string): void
    /** Guarda un PNG (frame actual) tras pedir el destino. null = cancelado */
    saveFrame(name: string, png: Uint8Array): Promise<IpcResult<string | null>>
  }
  /** Solo lo usa la ventana oculta de exportación */
  exportRunner: {
    data(jobId: string): Promise<ExportJobData>
    decode(req: DecodeRequest): Promise<IpcResult<DecodedFrame>>
    pushFrame(jobId: string, data: Uint8Array): Promise<IpcResult<null>>
    begin(jobId: string, modes: Record<string, AudioMode | undefined>): Promise<IpcResult<{ encoder: string; input: 'rgba' | 'yuv420p' }>>
    progress(jobId: string, frame: number, thumb?: string): void
    finish(jobId: string, timings?: Record<string, number>): Promise<IpcResult<null>>
    fail(jobId: string, message: string): void
  }
  prefs: {
    get(): Promise<Prefs>
    set(partial: Partial<Prefs>): Promise<IpcResult<Prefs>>
    /** Aplica la escala de la interfaz (zoom de la ventana) */
    applyScale(percent: number): void
  }
  app: {
    /** Archivo .vdproj con el que se abrió la aplicación (doble clic / asociación), una sola vez */
    takePendingFile(): Promise<string | null>
    /** Se pidió abrir un .vdproj con la aplicación ya en marcha */
    onOpenFile(cb: (file: string) => void): () => void
    onMenuAction(cb: (action: string) => void): () => void
    openExternal(url: string): void
  }
}

export const IPC = {
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowMaximizedChanged: 'window:maximized-changed',
  /** main → renderer: el usuario pidió cerrar la ventana (el renderer decide si hay cambios sin guardar) */
  windowCloseRequested: 'window:close-requested',
  /** renderer → main: cerrar la ventana de verdad (ya se resolvió el guardado) */
  windowForceClose: 'window:force-close',
  previewOpen: 'preview:open',
  previewInsert: 'preview:insert',
  previewInsertRequest: 'preview:insert-request',
  dialogDirectory: 'dialog:directory',
  dialogProjectFile: 'dialog:project-file',
  dialogMediaFiles: 'dialog:media-files',
  projectDefaultDir: 'project:default-dir',
  projectRecents: 'project:recents',
  projectOpenFolder: 'project:open-folder',
  projectRemoveRecent: 'project:remove-recent',
  projectCreate: 'project:create',
  projectOpen: 'project:open',
  projectSave: 'project:save',
  projectAutosave: 'project:autosave',
  projectClose: 'project:close',
  mediaPlan: 'media:plan',
  mediaImport: 'media:import',
  mediaImportEvent: 'media:import-event',
  mediaImportCancel: 'media:import-cancel',
  mediaTask: 'media:task',
  mediaWaveform: 'media:waveform',
  mediaProxyReady: 'media:proxy-ready',
  mediaReveal: 'media:reveal',
  clipboardWrite: 'clipboard:write',
  clipboardRead: 'clipboard:read',
  clipboardSaveImage: 'clipboard:save-image',
  mediaRelink: 'media:relink',
  mediaDeleteFile: 'media:delete-file',
  mediaRenameFile: 'media:rename-file',
  transitionsList: 'transitions:list',
  transitionsSave: 'transitions:save',
  transitionsCreate: 'transitions:create',
  transitionsDuplicate: 'transitions:duplicate',
  transitionsCopyToProject: 'transitions:copy-to-project',
  transitionsOpenFolder: 'transitions:open-folder',
  transitionsChanged: 'transitions:changed',
  helpOpen: 'help:open',
  exportCaps: 'export:caps',
  exportDefaultOutput: 'export:default-output',
  exportChooseOutput: 'export:choose-output',
  exportStart: 'export:start',
  exportCancel: 'export:cancel',
  exportProgress: 'export:progress',
  exportReveal: 'export:reveal',
  exportOpen: 'export:open',
  exportSaveFrame: 'export:save-frame',
  exportJobData: 'export:job-data',
  exportBegin: 'export:begin',
  exportDecode: 'export:decode',
  exportPushFrame: 'export:push-frame',
  exportReport: 'export:report',
  exportFinish: 'export:finish',
  exportFail: 'export:fail',
  prefsGet: 'prefs:get',
  prefsSet: 'prefs:set',
  appPendingFile: 'app:pending-file',
  appOpenFile: 'app:open-file',
  appMenuAction: 'app:menu-action',
  appOpenExternal: 'app:open-external'
} as const
