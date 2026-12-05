import { copyFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { ulid } from 'ulid'
import type { MediaBin, MediaItem } from '@shared/project-schema'
import type { ImportEvent, ImportPlan, ImportRequest, ImportResult } from '@shared/ipc'
import { mediaKindOf, probeFile } from './media-service'
import { toPosix } from './paths'

interface Candidate {
  path: string
  binId: string | null
}

export function isInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child))
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

export class ImportService {
  /** Expande carpetas y filtra por tipos soportados. Devuelve archivos y bandejas a crear. */
  async expand(paths: string[]): Promise<{ files: Candidate[]; bins: MediaBin[] }> {
    const files: Candidate[] = []
    const bins: MediaBin[] = []
    const walk = async (p: string, parentBin: string | null): Promise<void> => {
      const info = await stat(p).catch(() => null)
      if (!info) return
      if (info.isDirectory()) {
        const bin: MediaBin = { id: 'b_' + ulid(), name: basename(p), parentId: parentBin }
        const entries = (await readdir(p)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        const before = files.length
        const binIndex = bins.push(bin) - 1
        for (const e of entries) await walk(join(p, e), bin.id)
        const hasChildBins = bins.slice(binIndex + 1).length > 0
        if (files.length === before && !hasChildBins) bins.splice(binIndex, 1)
      } else if (mediaKindOf(p)) {
        files.push({ path: p, binId: parentBin })
      }
    }
    for (const p of paths) await walk(p, null)
    return { files, bins }
  }

  async plan(projectDir: string, paths: string[]): Promise<ImportPlan> {
    const { files } = await this.expand(paths)
    return { count: files.length, outsideCount: files.filter((f) => !isInside(projectDir, f.path)).length }
  }

  /** Controladores de los archivos en curso, por id de `ImportEvent`. */
  private readonly running = new Map<string, AbortController>()

  /** Cancela la copia/traslado de un archivo (si aún no empezó, se omite). */
  cancel(fileId: string): void {
    this.running.get(fileId)?.abort()
  }

  async import(
    projectDir: string,
    req: ImportRequest,
    onThumbnail: (item: MediaItem, abs: string) => void,
    onEvent: (e: ImportEvent) => void = () => {}
  ): Promise<ImportResult> {
    const { files, bins } = await this.expand(req.paths)
    const media: MediaItem[] = []
    const skipped: string[] = []
    const mediaDir = join(projectDir, 'media')

    // Solo los archivos que se copian o mueven pueden tardar: esos aparecen como "pendientes" en el panel.
    const ids = new Map<Candidate, string>()
    if (req.mode !== 'reference') {
      for (const f of files) {
        const kind = mediaKindOf(f.path)
        if (kind && !isInside(projectDir, f.path)) {
          const id = 'p_' + ulid()
          ids.set(f, id)
          this.running.set(id, new AbortController())
        }
      }
      if (ids.size > 0) {
        onEvent({
          type: 'start',
          bins,
          files: [...ids].map(([f, id]) => ({ id, name: basename(f.path), binId: f.binId, kind: mediaKindOf(f.path) as MediaItem['kind'] }))
        })
      }
    }

    for (const f of files) {
      const kind = mediaKindOf(f.path)
      if (!kind) continue
      const pendingId = ids.get(f)
      const signal = pendingId ? this.running.get(pendingId)?.signal : undefined
      let finalPath = f.path
      try {
        if (signal?.aborted) throw new CancelledError()
        const alreadyInside = isInside(projectDir, f.path)
        if (!alreadyInside && req.mode !== 'reference') {
          await mkdir(mediaDir, { recursive: true })
          finalPath = await uniqueTarget(mediaDir, basename(f.path))
          if (req.mode === 'copy') await copyAbortable(f.path, finalPath, signal)
          else await moveFile(f.path, finalPath, signal)
        }
        const inProject = isInside(projectDir, finalPath)
        const probe = await probeFile(finalPath, kind)
        // Un contenedor de video (p. ej. .mkv) sin pista de video es, en la práctica, audio.
        const realKind: MediaItem['kind'] = kind === 'video' && !probe.videoCodec && probe.hasAudio ? 'audio' : kind
        const item: MediaItem = {
          id: 'm_' + ulid(),
          path: inProject ? toPosix(relative(projectDir, finalPath)) : toPosix(finalPath),
          storage: inProject ? 'project' : 'external',
          kind: realKind,
          binId: f.binId,
          probe
        }
        if (req.existingPaths.includes(item.path) || media.some((m) => m.path === item.path)) {
          skipped.push(f.path)
          if (pendingId) onEvent({ type: 'file', id: pendingId })
          continue
        }
        media.push(item)
        onThumbnail(item, finalPath)
        if (pendingId) onEvent({ type: 'file', id: pendingId, item })
      } catch (e) {
        // Una copia cancelada no es un error: se descarta en silencio (el original nunca se toca).
        if (!(e instanceof CancelledError)) skipped.push(`${f.path} (${e instanceof Error ? e.message : String(e)})`)
        if (pendingId) onEvent({ type: 'file', id: pendingId })
      } finally {
        if (pendingId) this.running.delete(pendingId)
      }
    }
    const usedBins = new Set(media.map((m) => m.binId).filter(Boolean))
    const keep = bins.filter((b) => usedBins.has(b.id) || bins.some((c) => c.parentId === b.id))
    return { media, bins: keep, skipped }
  }
}

/** Conserva el nombre; en conflicto agrega " (2)", " (3)"… */
export async function uniqueTarget(dir: string, name: string): Promise<string> {
  const ext = extname(name)
  const stem = basename(name, ext)
  let candidate = join(dir, name)
  for (let i = 2; existsSync(candidate); i++) candidate = join(dir, `${stem} (${i})${ext}`)
  return candidate
}

export class CancelledError extends Error {
  constructor() {
    super('Cancelado')
    this.name = 'CancelledError'
  }
}

/** Copia por streams para poder cancelarla; si se cancela o falla, borra la copia parcial. */
export async function copyAbortable(from: string, to: string, signal?: AbortSignal): Promise<void> {
  if (!signal) return copyFile(from, to)
  try {
    await pipeline(createReadStream(from), createWriteStream(to, { flags: 'wx' }), { signal })
  } catch (e) {
    await rm(to, { force: true }).catch(() => {})
    if (signal.aborted) throw new CancelledError()
    throw e
  }
}

/** Mover; entre unidades distintas = copiar + verificar tamaño + borrar original. */
export async function moveFile(from: string, to: string, signal?: AbortSignal): Promise<void> {
  try {
    await rename(from, to)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
    await mkdir(dirname(to), { recursive: true })
    await copyAbortable(from, to, signal)
    const [a, b] = await Promise.all([stat(from), stat(to)])
    if (a.size !== b.size) {
      await rm(to, { force: true })
      throw new Error('La copia no coincide en tamaño; el original no se tocó.')
    }
    await rm(from)
  }
}
