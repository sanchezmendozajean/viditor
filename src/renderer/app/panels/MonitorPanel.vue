<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { buildFrame, clipGeometry, clipMatrix, solvePosition, setCropKeepingContent, applyMatrix, worldCenter, activeClipsAt, type DrawOp, type Matrix } from '@shared/render-model'
import { formatTimecode, parseTimecode } from '@shared/timecode'
import { scaleTextGenerator, contentSize } from '@shared/generated'
import type { Clip, TextGenerator } from '@shared/project-schema'
import { isAnimated } from '@shared/keyframes'
import { engine } from '@/engine/engine'
import { fitTextBox } from '@/engine/layer-raster'
import { useProjectStore } from '@/stores/project'
import { useTimelineStore } from '@/stores/timeline'
import { useAppPrefs } from '@/stores/prefs'
import { useTimelinePlayback, type Quality } from '@/stores/playback'
import Panel from '../components/Panel.vue'
import Icon from '../components/Icon.vue'

const project = useProjectStore()
const tl = useTimelineStore()
const pb = useTimelinePlayback()
const prefs = useAppPrefs()

const canvas = ref<HTMLCanvasElement | null>(null)
const stage = ref<SVGSVGElement | null>(null)
const editingTc = ref(false)
const tcText = ref('')
const tcInput = ref<HTMLInputElement | null>(null)

const settings = computed(() => project.project?.settings)
const W = computed(() => settings.value?.width ?? 1920)
const H = computed(() => settings.value?.height ?? 1080)
const ratio = computed(() => W.value / H.value)
const fmt = (t: number): string => {
  const f = settings.value?.fps ?? { num: 30, den: 1 }
  return formatTimecode(t, f.num, f.den)
}

onMounted(() => {
  if (canvas.value) engine.attach(canvas.value)
})
onUnmounted(() => engine.detach())

// ───────── Transporte ─────────

function frameStep(n: number): void {
  engine.step(n)
}
const qualities: { v: Quality; label: string }[] = [
  { v: 'full', label: 'Completa' },
  { v: 'half', label: '½' },
  { v: 'quarter', label: '¼' }
]
async function startEditTc(): Promise<void> {
  editingTc.value = true
  tcText.value = fmt(tl.playhead)
  await nextTick()
  tcInput.value?.select()
}
function commitTc(): void {
  if (!editingTc.value) return
  editingTc.value = false
  const f = settings.value?.fps
  const t = f ? parseTimecode(tcText.value, f.num, f.den) : null
  if (t !== null) tl.setPlayhead(t)
}
function onMaster(e: Event): void {
  project.mutate((p) => (p.settings.masterVolume = Number((e.target as HTMLInputElement).value) / 100))
}

// ───────── Caja de transformación ─────────

const target = computed(() => {
  const p = project.project
  if (!p || tl.selectedClips.length !== 1) return null
  const clip = tl.selectedClips[0]
  if (!clip) return null
  const track = p.tracks.find((t) => t.id === clip.trackId)
  const media = p.media.find((m) => m.id === clip.mediaId)
  if (!track || track.kind !== 'video' || !media || media.kind === 'audio' || tl.isLocked(clip.trackId)) return null
  if (!activeClipsAt(p, tl.playhead).some((a) => a.clip.id === clip.id)) return null
  const g = clipGeometry(p.settings, clip, media)
  return { clip, g, m: clipMatrix(p.settings, clip, g) }
})

const corners = computed(() => {
  const t = target.value
  if (!t) return null
  const P = (u: number, v: number): [number, number] => applyMatrix(t.m, u, v)
  return { tl: P(0, 0), tr: P(1, 0), br: P(1, 1), bl: P(0, 1) }
})
const poly = computed(() => (corners.value ? [corners.value.tl, corners.value.tr, corners.value.br, corners.value.bl].map((p) => p.join(',')).join(' ') : ''))
// El tamaño en pantalla del lienzo solo se conoce tras pintar: se recalcula tras cada cambio de zoom.
const layoutTick = ref(0)
const k = computed(() => (layoutTick.value, 1) / Math.max(0.1, (stage.value?.getBoundingClientRect().width ?? W.value) / W.value)) // unidades de proyecto por píxel de pantalla
const hs = computed(() => 5 * k.value)

const handles = computed(() => {
  const t = target.value
  if (!t) return []
  const list: { id: string; hu: number; hv: number; pos: [number, number] }[] = []
  for (const hv of [0, 0.5, 1]) {
    for (const hu of [0, 0.5, 1]) {
      if (hu === 0.5 && hv === 0.5) continue
      list.push({ id: `${hu}-${hv}`, hu: (hu - 0.5) * 2, hv: (hv - 0.5) * 2, pos: applyMatrix(t.m, hu, hv) })
    }
  }
  return list
})
const rotHandle = computed(() => {
  const t = target.value
  if (!t) return null
  const top = applyMatrix(t.m, 0.5, 0)
  const c = worldCenter(t.m)
  const dx = top[0] - c[0]
  const dy = top[1] - c[1]
  const len = Math.hypot(dx, dy) || 1
  const off = 26 * k.value
  return { from: top, pos: [top[0] + (dx / len) * off, top[1] + (dy / len) * off] as [number, number] }
})
const anchorPos = computed(() => (target.value ? applyMatrix(target.value.m, target.value.clip.transform.anchorX, target.value.clip.transform.anchorY) : null))
/** Posiciones (en unidades de proyecto) de las guías activas: verticales (x) y horizontales (y). */
const guides = ref<{ xs: number[]; ys: number[] }>({ xs: [], ys: [] })

function toProject(e: { clientX: number; clientY: number }): [number, number] {
  const r = stage.value?.getBoundingClientRect()
  if (!r) return [0, 0]
  return [((e.clientX - r.left) / r.width) * W.value, ((e.clientY - r.top) / r.height) * H.value]
}

// ───────── Herramientas ─────────

type Tool = 'select' | 'crop'
const tool = ref<Tool>('select')
/** Recortar solo aplica a un clip de video o imagen seleccionado (no a texto ni formas). */
const cropAllowed = computed(() => !!target.value && !target.value.clip.generator)
const cropping = computed(() => tool.value === 'crop' && cropAllowed.value)
watch(cropAllowed, (ok) => {
  if (!ok) tool.value = 'select'
})

/**
 * Tiradores de recorte: «L» en las esquinas y barras cortas en los lados, orientados con la rotación del clip.
 * Cada uno es un trazo (`d`) que se dibuja en negro con borde blanco.
 */
const cropHandles = computed(() => {
  const t = target.value
  if (!cropping.value || !t) return []
  const m = t.m
  const len = (x: number, y: number): number => Math.hypot(x, y) || 1
  const ex: [number, number] = [m[0] / len(m[0], m[1]), m[1] / len(m[0], m[1])]
  const ey: [number, number] = [m[2] / len(m[2], m[3]), m[3] / len(m[2], m[3])]
  const a = 15 * k.value // largo de los brazos, en unidades de proyecto
  const pt = (o: [number, number], v: [number, number], d: number): string => `${o[0] + v[0] * d},${o[1] + v[1] * d}`
  return handles.value.map((h) => {
    const P = h.pos
    let d: string
    if (h.hu !== 0 && h.hv !== 0) d = `M${pt(P, ex, -h.hu * a)} L${P[0]},${P[1]} L${pt(P, ey, -h.hv * a)}` // esquina en «L», hacia dentro
    else if (h.hu !== 0) d = `M${pt(P, ey, -a * 0.8)} L${pt(P, ey, a * 0.8)}` // lado vertical
    else d = `M${pt(P, ex, -a * 0.8)} L${pt(P, ex, a * 0.8)}` // lado horizontal
    return { id: h.id, hu: h.hu, hv: h.hv, d }
  })
})
/** Cuadrícula de tercios sobre la parte visible. */
const cropGrid = computed(() => {
  const t = target.value
  if (!cropping.value || !t) return ''
  const P = (u: number, v: number): string => applyMatrix(t.m, u, v).join(',')
  return [1 / 3, 2 / 3].map((f) => `M${P(f, 0)} L${P(f, 1)} M${P(0, f)} L${P(1, f)}`).join(' ')
})

/** Contorno punteado del fuente completo (lo recortado también): sirve de guía para recuperar lo recortado. */
const cropGhost = computed(() => {
  const t = target.value
  if (!cropping.value || !t) return ''
  const { crop, flipH, flipV } = t.clip.transform
  const L = flipH ? crop.right : crop.left
  const R = flipH ? crop.left : crop.right
  const T = flipV ? crop.bottom : crop.top
  const B = flipV ? crop.top : crop.bottom
  const u0 = -L / t.g.cw
  const u1 = 1 + R / t.g.cw
  const v0 = -T / t.g.ch
  const v1 = 1 + B / t.g.ch
  return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => applyMatrix(t.m, u as number, v as number).join(',')).join(' ')
})

// ───────── Selección desde el monitor ─────────

/** ¿El punto (x, y) del proyecto cae dentro del cuadro (con su rotación) que describe la matriz? */
function insideMatrix(m: Matrix, x: number, y: number): boolean {
  const det = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(det) < 1e-9) return false
  const dx = x - m[4]
  const dy = y - m[5]
  const u = (m[3] * dx - m[2] * dy) / det
  const v = (-m[1] * dx + m[0] * dy) / det
  return u >= 0 && u <= 1 && v >= 0 && v <= 1
}

/**
 * Clip más cercano al frente bajo el punto, entre los que se VEN en el cabezal (pista visible, clip habilitado y dentro
 * de su rango, opacidad y desvanecimiento > 0). Usa el mismo `buildFrame` que el render: lo que no se dibuja, no se selecciona.
 */
function layerAt(x: number, y: number): DrawOp | null {
  const p = project.project
  if (!p) return null
  const layers: DrawOp[] = []
  for (const op of buildFrame(p, tl.playhead).ops) {
    if (op.kind === 'transition') layers.push(...[op.leave, op.enter].filter((l): l is DrawOp => l !== null))
    else layers.push(op)
  }
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i] as DrawOp
    if (l.opacity > 0.01 && insideMatrix(l.matrix, x, y)) return l
  }
  return null
}
const clipAt = (x: number, y: number): string | null => layerAt(x, y)?.clipId ?? null

// Resaltado al pasar el mouse: contorno del clip que se seleccionaría con un clic (no del ya seleccionado)
const hoverPoly = ref('')
function onStageMove(e: PointerEvent): void {
  if (e.buttons) return hideHover() // durante un arrastre no se resalta
  const [x, y] = toProject(e)
  const l = layerAt(x, y)
  if (!l || tl.selection.includes(l.clipId)) return hideHover()
  const m = l.matrix
  hoverPoly.value = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => applyMatrix(m, u as number, v as number).join(',')).join(' ')
}
function hideHover(): void {
  if (hoverPoly.value) hoverPoly.value = ''
}
watch(() => [tl.playhead, tl.selection], hideHover, { deep: true })

/** Clic en el monitor: selecciona el clip visible bajo el cursor (y lo arrastra si se mueve); en vacío, quita la selección. */
function onStageDown(e: PointerEvent): void {
  if (e.button !== 0) return
  const el = e.target as Element
  if (el.closest('.handle, .anchor, .crop-h')) return // tiradores y anclaje del clip seleccionado
  const [x, y] = toProject(e)
  const id = clipAt(x, y)
  if (!id) {
    if (el.classList.contains('box')) return // recuadro del clip seleccionado (p. ej. con opacidad 0): se puede arrastrar igual
    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) tl.select([])
    return
  }
  if (tl.selection.includes(id) && !e.ctrlKey && !e.metaKey) return // ya seleccionado: su recuadro gestiona el arrastre
  e.preventDefault()
  e.stopPropagation()
  const clip = project.project?.clips.find((c) => c.id === id)
  if (e.ctrlKey || e.metaKey) return tl.toggleSelect(id)
  if (e.shiftKey) tl.select([id], true)
  else tl.select([id])
  if (clip) tl.selectedTrackId = clip.trackId
  // El recuadro del clip recién seleccionado aparece en el siguiente ciclo: entonces se puede arrastrar de inmediato
  void nextTick(() => startMove(e))
}

/** Registra el gesto: mutaciones en vivo + un solo comando al soltar. */
function gesture(e: PointerEvent, label: string, onMove: (p: [number, number], ev: PointerEvent) => void): void {
  if (e.button !== 0) return // el botón central (paneo) y el derecho no inician gestos sobre el clip
  e.preventDefault()
  e.stopPropagation()
  const before = tl.snapshot()
  const move = (ev: PointerEvent): void => onMove(toProject(ev), ev)
  const up = (): void => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    guides.value = { xs: [], ys: [] }
    tl.commit(label, before)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function startMove(e: PointerEvent): void {
  const t = target.value
  if (!t) return
  const p0 = toProject(e)
  const x0 = t.clip.transform.x
  const y0 = t.clip.transform.y
  const cs = t.m && corners.value ? [corners.value.tl, corners.value.tr, corners.value.br, corners.value.bl] : []
  const bx = cs.map((q) => q[0])
  const by = cs.map((q) => q[1])
  // Bordes y centro del recuadro del clip, que se imantan a los bordes y al centro del lienzo
  const ex = [Math.min(...bx), (Math.min(...bx) + Math.max(...bx)) / 2, Math.max(...bx)]
  const ey = [Math.min(...by), (Math.min(...by) + Math.max(...by)) / 2, Math.max(...by)]
  const snapAxis = (edges: number[], d: number, targets: number[], thr: number): { d: number; line: number | null } => {
    let best: { d: number; line: number } | null = null
    for (const ed of edges) for (const tg of targets) {
      const off = tg - (ed + d)
      if (Math.abs(off) < thr && (!best || Math.abs(off) < Math.abs(best.d - d))) best = { d: d + off, line: tg }
    }
    return best ?? { d, line: null }
  }
  gesture(e, 'Mover clip', (p, ev) => {
    let dx = p[0] - p0[0]
    let dy = p[1] - p0[1]
    const snap = 6 * k.value
    const xs: number[] = []
    const ys: number[] = []
    if (prefs.smartGuides && !ev.altKey) {
      const sx = snapAxis(ex, dx, [0, W.value / 2, W.value], snap)
      const sy = snapAxis(ey, dy, [0, H.value / 2, H.value], snap)
      dx = sx.d
      dy = sy.d
      if (sx.line !== null) xs.push(sx.line)
      if (sy.line !== null) ys.push(sy.line)
    }
    guides.value = { xs, ys }
    tl.liveSelected((c) => {
      c.transform.x = Math.round((x0 + dx) * 10) / 10
      c.transform.y = Math.round((y0 + dy) * 10) / 10
    })
  })
}

function startScale(e: PointerEvent, hu: number, hv: number): void {
  const t = target.value
  const s = settings.value
  if (!t || !s) return
  const { clip, g, m } = t
  const tr = clip.transform
  const th = (tr.rotation * Math.PI) / 180
  const ux: [number, number] = [Math.cos(th), Math.sin(th)]
  const vx: [number, number] = [-Math.sin(th), Math.cos(th)]
  const C = worldCenter(m)
  const sx0 = tr.scaleX
  const sy0 = tr.scaleY
  const x0 = tr.x
  const y0 = tr.y
  const corner = hu !== 0 && hv !== 0
  // Un texto no se amplía como imagen (se vería borroso): el factor se «hornea» en el tamaño de fuente, el cuadro, el
  // contorno, la sombra y el fondo, y la escala del clip se queda cerca de 1 (como al redimensionar texto en Illustrator).
  const gen0: TextGenerator | null = clip.generator?.type === 'text' && !isAnimated(clip, 'scaleX') && !isAnimated(clip, 'scaleY') ? JSON.parse(JSON.stringify(clip.generator)) : null
  const [cw0, ch0] = gen0 ? contentSize(gen0) : [1, 1]
  const writeScale = (c: Clip, fx: number, fy: number): void => {
    const Sx = sx0 * fx
    const Sy = sy0 * fy
    if (!gen0 || c.generator?.type !== 'text') {
      c.transform.scaleX = Sx
      c.transform.scaleY = Sy
      return
    }
    // m: factor de horneado (media geométrica); el resto, si el cambio no es proporcional, queda como escala del clip
    const m = Math.min(Math.max(Math.sqrt(Sx * Sy), 1 / gen0.fontSize), 8000 / Math.max(cw0, ch0))
    const ng = scaleTextGenerator(gen0, m)
    if (ng.autoFit) Object.assign(ng, fitTextBox(ng))
    c.generator = ng
    c.transform.scaleX = Sx / m
    c.transform.scaleY = Sy / m
  }
  // El punto de anclaje queda fijo: la distancia del tirador al anclaje (no al centro) fija el nuevo tamaño.
  // Si el tirador arrastrado está sobre el propio anclaje (en ese eje no hay referencia), se escala desde el centro.
  const P = applyMatrix(m, tr.anchorX, tr.anchorY)
  const offU = (hu + 1) / 2 - tr.anchorX
  const offV = (hv + 1) / 2 - tr.anchorY
  const degX = hu !== 0 && Math.abs(offU) < 0.02
  const degY = hv !== 0 && Math.abs(offV) < 0.02
  const aboutAnchor = corner ? !(degX && degY) : hu !== 0 ? !degX : !degY
  const axisAligned = Math.abs(Math.sin(th)) < 1e-6 // con otros ángulos el borde no es horizontal/vertical: sin imán
  const cosT = Math.cos(th)
  /**
   * Imanta el borde que se arrastra a los bordes y al centro del lienzo (guías inteligentes).
   * `O` es el punto fijo y `ox/oy` la posición del tirador respecto a él, en unidades del cuadro (por factor de escala).
   */
  const snapScale = (fx: number, fy: number, O: [number, number], ox: number, oy: number, free: boolean, ev: PointerEvent): [number, number] => {
    guides.value = { xs: [], ys: [] }
    if (!prefs.smartGuides || ev.altKey || !axisAligned) return [fx, fy]
    const thr = 6 * k.value
    const useX = hu !== 0 && Math.abs(ox) > 1e-6
    const useY = hv !== 0 && Math.abs(oy) > 1e-6
    const cands: { axis: 'x' | 'y'; f: number; line: number; err: number }[] = []
    if (useX) for (const tg of [0, W.value / 2, W.value]) {
      const f = (tg - O[0]) / (cosT * ox * g.bw)
      const err = Math.abs((f - fx) * ox * g.bw)
      if (f >= 0.01 && err < thr) cands.push({ axis: 'x', f, line: tg, err })
    }
    if (useY) for (const tg of [0, H.value / 2, H.value]) {
      const f = (tg - O[1]) / (cosT * oy * g.bh)
      const err = Math.abs((f - fy) * oy * g.bh)
      if (f >= 0.01 && err < thr) cands.push({ axis: 'y', f, line: tg, err })
    }
    const out: [number, number] = [fx, fy]
    if (!free) {
      // Proporción bloqueada: un solo factor para ambos ejes; gana la guía más cercana
      const best = cands.sort((a, b) => a.err - b.err)[0]
      if (best) {
        out[0] = out[1] = best.f
        guides.value = best.axis === 'x' ? { xs: [best.line], ys: [] } : { xs: [], ys: [best.line] }
      }
      return out
    }
    const bx = cands.filter((c) => c.axis === 'x').sort((a, b) => a.err - b.err)[0]
    const by = cands.filter((c) => c.axis === 'y').sort((a, b) => a.err - b.err)[0]
    if (bx) out[0] = bx.f
    if (by) out[1] = by.f
    guides.value = { xs: bx ? [bx.line] : [], ys: by ? [by.line] : [] }
    return out
  }
  gesture(e, 'Escalar clip', (p, ev) => {
    if (aboutAnchor) {
      const rx = p[0] - P[0]
      const ry = p[1] - P[1]
      const lx = rx * ux[0] + ry * ux[1]
      const ly = rx * vx[0] + ry * vx[1]
      const free = ev.shiftKey || !tr.lockAspect
      let fx = 1
      let fy = 1
      if (corner && !free) {
        const h0 = offU * g.bw
        const h1 = offV * g.bh
        fx = fy = (lx * h0 + ly * h1) / (h0 * h0 + h1 * h1)
      } else if (corner) {
        fx = degX ? 1 : lx / (offU * g.bw)
        fy = degY ? 1 : ly / (offV * g.bh)
      } else if (hu !== 0) {
        fx = lx / (offU * g.bw)
        fy = tr.lockAspect && !ev.shiftKey ? fx : 1
      } else {
        fy = ly / (offV * g.bh)
        fx = tr.lockAspect && !ev.shiftKey ? fy : 1
      }
      fx = Math.max(0.01, fx)
      fy = Math.max(0.01, fy)
      ;[fx, fy] = snapScale(fx, fy, P, offU, offV, free, ev)
      tl.liveSelected((c) => {
        writeScale(c, fx, fy)
        // El anclaje no se mueve: x/y compensan el cambio de tamaño del cuadro
        c.transform.x = x0 + (tr.anchorX - 0.5) * (g.bw - g.bw * fx)
        c.transform.y = y0 + (tr.anchorY - 0.5) * (g.bh - g.bh * fy)
      })
      return
    }
    const rel: [number, number] = [p[0] - C[0], p[1] - C[1]]
    const lx = rel[0] * ux[0] + rel[1] * ux[1]
    const ly = rel[0] * vx[0] + rel[1] * vx[1]
    let fx = 1
    let fy = 1
    if (corner) {
      const h: [number, number] = [hu * (g.bw / 2), hv * (g.bh / 2)]
      const f = (lx * h[0] + ly * h[1]) / (h[0] * h[0] + h[1] * h[1])
      fx = fy = f
      if (ev.shiftKey || !tr.lockAspect) {
        fx = Math.abs(lx) / (g.bw / 2)
        fy = Math.abs(ly) / (g.bh / 2)
      }
    } else if (hu !== 0) {
      fx = Math.abs(lx) / (g.bw / 2)
      if (tr.lockAspect && !ev.shiftKey) fy = fx
    } else {
      fy = Math.abs(ly) / (g.bh / 2)
      if (tr.lockAspect && !ev.shiftKey) fx = fy
    }
    fx = Math.max(0.01, fx)
    fy = Math.max(0.01, fy)
    ;[fx, fy] = snapScale(fx, fy, C, hu / 2, hv / 2, ev.shiftKey || !tr.lockAspect, ev)
    const bw = g.bw * fx
    const bh = g.bh * fy
    const pos = solvePosition(s, C, { bw, bh }, tr.rotation, { x: tr.anchorX, y: tr.anchorY })
    tl.liveSelected((c) => {
      writeScale(c, fx, fy)
      c.transform.x = pos.x
      c.transform.y = pos.y
    })
  })
}

/** Arrastre de un tirador con la herramienta Recortar: cambia los bordes de recorte (en píxeles del fuente). */
function startCrop(e: PointerEvent, hu: number, hv: number): void {
  const t = target.value
  if (!t) return
  const { clip, g, m } = t
  const tr = clip.transform
  const c0 = { ...tr.crop }
  const det = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(det) < 1e-9) return
  // Lado tal como se VE → borde del fuente (el volteo los intercambia)
  const keyH = hu === 0 ? null : (hu < 0) !== tr.flipH ? 'left' : 'right'
  const keyV = hv === 0 ? null : (hv < 0) !== tr.flipV ? 'top' : 'bottom'
  const apply = (cl: Clip, key: 'left' | 'top' | 'right' | 'bottom', value: number): void => {
    const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
    const total = key === 'left' || key === 'right' ? g.sw : g.sh
    const max = total - 1 - cl.transform.crop[opposite[key]] // siempre queda al menos 1 px visible
    setCropKeepingContent(cl.transform, g, key, Math.round(Math.min(max, Math.max(0, value))))
  }
  gesture(e, 'Recortar clip', (p) => {
    const dx = p[0] - m[4]
    const dy = p[1] - m[5]
    // (u, v): posición del puntero en el cuadro del clip AL EMPEZAR (0..1 = visible; fuera = ya recortado)
    const u = (m[3] * dx - m[2] * dy) / det
    const v = (-m[1] * dx + m[0] * dy) / det
    tl.liveSelected((cl) => {
      if (keyH) apply(cl, keyH, c0[keyH] + (hu < 0 ? u : 1 - u) * g.cw)
      if (keyV) apply(cl, keyV, c0[keyV] + (hv < 0 ? v : 1 - v) * g.ch)
    })
  })
}

function startRotate(e: PointerEvent): void {
  const t = target.value
  const pivot = anchorPos.value
  if (!t || !pivot) return
  const r0 = t.clip.transform.rotation
  const a0 = Math.atan2(toProject(e)[1] - pivot[1], toProject(e)[0] - pivot[0])
  gesture(e, 'Rotar clip', (p, ev) => {
    const a = Math.atan2(p[1] - pivot[1], p[0] - pivot[0])
    let r = r0 + ((a - a0) * 180) / Math.PI
    if (ev.shiftKey) r = Math.round(r / 15) * 15
    tl.liveSelected((c) => (c.transform.rotation = Math.round(r * 10) / 10))
  })
}

function startAnchor(e: PointerEvent): void {
  const t = target.value
  const s = settings.value
  if (!t || !s) return
  const C = worldCenter(t.m)
  const { clip, g } = t
  const [a, b, c, d, ex, fy] = t.m
  const det = a * d - b * c
  gesture(e, 'Mover anclaje', (p) => {
    // Inversa de la matriz: coordenadas (u,v) del cuadro bajo el puntero
    const dx = p[0] - ex
    const dy = p[1] - fy
    const u = (d * dx - c * dy) / det
    const v = (-b * dx + a * dy) / det
    const ax = Math.max(-1, Math.min(2, u))
    const ay = Math.max(-1, Math.min(2, v))
    const pos = solvePosition(s, C, g, clip.transform.rotation, { x: ax, y: ay })
    tl.liveSelected((cl) => {
      cl.transform.anchorX = Math.round(ax * 1000) / 1000
      cl.transform.anchorY = Math.round(ay * 1000) / 1000
      cl.transform.x = pos.x
      cl.transform.y = pos.y
    })
  })
}

// ───────── Teclado y rueda sobre el clip seleccionado ─────────

/** Zoom de la vista previa en %, relativo al ajuste al panel (100 % = el lienzo cabe en el monitor). No cambia el proyecto. */
const ZOOM_MIN = 50
const ZOOM_MAX = 150
const ZOOM_STEP = 10
const viewZoom = ref(100)
watch(viewZoom, () => layoutTick.value++, { flush: 'post' })

// Paneo con el botón central: desplazamiento de la vista previa en píxeles de pantalla (útil con el zoom alto)
const pan = ref({ x: 0, y: 0 })
const panning = ref(false)
const PAN_MARGIN = 60 // píxeles del cuadro que siempre quedan a la vista
function resetView(): void {
  viewZoom.value = 100
  pan.value = { x: 0, y: 0 }
}
function startPan(e: PointerEvent): void {
  if (e.button !== 1) return
  e.preventDefault()
  const stageEl = e.currentTarget as HTMLElement
  const frameEl = stageEl.querySelector('.frame') as HTMLElement | null
  if (!frameEl) return
  stageEl.setPointerCapture(e.pointerId)
  const x0 = e.clientX
  const y0 = e.clientY
  const p0 = { ...pan.value }
  const limX = (stageEl.clientWidth + frameEl.offsetWidth) / 2 - PAN_MARGIN
  const limY = (stageEl.clientHeight + frameEl.offsetHeight) / 2 - PAN_MARGIN
  panning.value = true
  const move = (ev: PointerEvent): void => {
    pan.value = {
      x: Math.min(limX, Math.max(-limX, p0.x + ev.clientX - x0)),
      y: Math.min(limY, Math.max(-limY, p0.y + ev.clientY - y0))
    }
  }
  const up = (ev: PointerEvent): void => {
    stageEl.releasePointerCapture(ev.pointerId)
    stageEl.removeEventListener('pointermove', move)
    stageEl.removeEventListener('pointerup', up)
    stageEl.removeEventListener('pointercancel', up)
    panning.value = false
  }
  stageEl.addEventListener('pointermove', move)
  stageEl.addEventListener('pointerup', up)
  stageEl.addEventListener('pointercancel', up)
}

/** Cambio puntual de transformación como un solo comando de historial. */
function quickEdit(label: string, fn: Parameters<typeof tl.liveSelected>[0]): void {
  const before = tl.snapshot()
  tl.liveSelected(fn)
  tl.commit(label, before)
}

function onMonitorKey(e: KeyboardEvent): void {
  const tag = (e.target as HTMLElement).tagName
  if (tag === 'INPUT' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return
  const dir: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  const d = dir[e.key]
  if (!d || !target.value) return // sin clip transformable, las flechas siguen moviendo fotogramas
  e.preventDefault()
  e.stopPropagation()
  // 1 píxel de la vista previa (10 con Mayús), convertido a unidades de proyecto
  const step = k.value * (e.shiftKey ? 10 : 1)
  const dx = Math.round(d[0] * step * 10) / 10
  const dy = Math.round(d[1] * step * 10) / 10
  quickEdit('Mover clip', (c) => {
    c.transform.x = Math.round((c.transform.x + dx) * 10) / 10
    c.transform.y = Math.round((c.transform.y + dy) * 10) / 10
  })
}

function onWheel(e: WheelEvent): void {
  if (!e.deltaY) return
  const next = Math.round(viewZoom.value / ZOOM_STEP) * ZOOM_STEP + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)
  viewZoom.value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next))
  if (viewZoom.value <= 100) pan.value = { x: 0, y: 0 } // sin zoom no hay nada que desplazar
}

const cursorFor =(hu: number, hv: number): string => (hu !== 0 && hv !== 0 ? (hu * hv > 0 ? 'nwse-resize' : 'nesw-resize') : hu !== 0 ? 'ew-resize' : 'ns-resize')
</script>

<template>
  <Panel title="Monitor del programa" help="monitor">
    <div class="monitor" tabindex="0" data-testid="monitor" @pointerdown.capture="($event.currentTarget as HTMLElement).focus({ preventScroll: true })" @keydown="onMonitorKey" @wheel.prevent="onWheel">
      <div class="work">
      <div class="tools" role="toolbar" aria-label="Herramientas del monitor" data-testid="monitor-tools">
        <button class="icon-btn tool" :class="{ on: tool === 'select' }" title="Seleccionar: elegir, mover y cambiar el tamaño del clip" data-testid="tool-select" @click="tool = 'select'"><Icon name="pointer" :size="16" /></button>
        <button
          class="icon-btn tool"
          :class="{ on: cropping }"
          :disabled="!cropAllowed"
          :title="cropAllowed ? 'Recortar: arrastra los tiradores para recortar el clip' : 'Recortar: selecciona un clip de video o imagen (no aplica a texto ni formas)'"
          data-testid="tool-crop"
          @click="tool = 'crop'"
        >
          <Icon name="crop" :size="16" />
        </button>
      </div>
      <div class="stage" :class="{ panning }" data-testid="monitor-stage" @pointerdown="startPan" @mousedown.middle.prevent @auxclick.prevent>
        <div class="frame" :style="{ '--ratio': ratio, '--zoom': viewZoom / 100, transform: `translate(${pan.x}px, ${pan.y}px)` }" data-testid="monitor-frame">
          <canvas ref="canvas" class="gl" data-testid="monitor-canvas" />
          <svg ref="stage" class="overlay" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" @pointerdown.capture="onStageDown" @pointermove="onStageMove" @pointerleave="hideHover">
            <polygon v-if="hoverPoly" :points="hoverPoly" class="hover-box" data-testid="hover-box" />
            <polygon v-if="cropGhost" :points="cropGhost" class="crop-ghost" data-testid="crop-ghost" />
            <template v-if="target && corners">
              <line v-for="gx in guides.xs" :key="'x' + gx" :x1="gx" y1="0" :x2="gx" :y2="H" class="guide" />
              <line v-for="gy in guides.ys" :key="'y' + gy" x1="0" :y1="gy" :x2="W" :y2="gy" class="guide" />
              <polygon :points="poly" class="box" data-testid="transform-box" @pointerdown="startMove" />
              <template v-if="cropping">
                <path :d="cropGrid" class="crop-grid" />
                <g v-for="h in cropHandles" :key="'c' + h.id" class="crop-h" :style="{ cursor: cursorFor(h.hu, h.hv) }" :data-testid="`crop-handle-${h.id}`" @pointerdown="startCrop($event, h.hu, h.hv)">
                  <path :d="h.d" class="hit" />
                  <path :d="h.d" class="outline" />
                  <path :d="h.d" class="fill" />
                </g>
              </template>
              <template v-if="rotHandle && !cropping">
                <line :x1="rotHandle.from[0]" :y1="rotHandle.from[1]" :x2="rotHandle.pos[0]" :y2="rotHandle.pos[1]" class="rot-line" />
                <circle :cx="rotHandle.pos[0]" :cy="rotHandle.pos[1]" :r="hs * 0.9" class="handle round" style="cursor: crosshair" data-testid="handle-rotate" @pointerdown="startRotate" />
              </template>
              <rect
                v-for="h in cropping ? [] : handles"
                :key="h.id"
                :x="h.pos[0] - hs"
                :y="h.pos[1] - hs"
                :width="hs * 2"
                :height="hs * 2"
                class="handle"
                :style="{ cursor: cursorFor(h.hu, h.hv) }"
                :data-testid="`handle-${h.id}`"
                @pointerdown="startScale($event, h.hu, h.hv)"
              />
              <g v-if="anchorPos && !cropping" class="anchor" data-testid="anchor-point" @pointerdown="startAnchor">
                <circle :cx="anchorPos[0]" :cy="anchorPos[1]" :r="hs * 1.1" />
                <line :x1="anchorPos[0] - hs * 1.8" :y1="anchorPos[1]" :x2="anchorPos[0] + hs * 1.8" :y2="anchorPos[1]" />
                <line :x1="anchorPos[0]" :y1="anchorPos[1] - hs * 1.8" :x2="anchorPos[0]" :y2="anchorPos[1] + hs * 1.8" />
              </g>
            </template>
          </svg>
        </div>
      </div>
      </div>

      <div class="bar">
        <div class="tc-wrap">
          <input v-if="editingTc" ref="tcInput" v-model="tcText" class="tc-edit mono" type="text" @blur="commitTc" @keydown.enter="($event.target as HTMLInputElement).blur()" @keydown.esc="editingTc = false" />
          <span v-else class="tc mono accent" data-testid="monitor-tc" title="Clic para escribir un timecode" @click="startEditTc">{{ fmt(tl.playhead) }}</span>
        </div>
        <div class="transport">
          <button class="icon-btn" title="Ir al inicio (Home)" data-testid="go-start" @click="tl.setPlayhead(0)"><Icon name="skipBack" :size="14" /></button>
          <button class="icon-btn" title="Frame anterior (←)" data-testid="frame-back" @click="frameStep(-1)"><Icon name="left" :size="14" /></button>
          <button class="icon-btn play" :title="pb.playing ? 'Pausa (Espacio)' : 'Reproducir (Espacio)'" data-testid="play" @click="engine.toggle()">
            <Icon :name="pb.playing ? 'pause' : 'play'" :size="15" />
          </button>
          <button class="icon-btn" title="Frame siguiente (→)" data-testid="frame-fwd" @click="frameStep(1)"><Icon name="rightArrow" :size="14" /></button>
          <button class="icon-btn" title="Ir al final (End)" @click="tl.setPlayhead(tl.duration)"><Icon name="skipFwd" :size="14" /></button>
          <button class="icon-btn" :class="{ on: pb.loop }" title="Bucle" data-testid="loop" @click="pb.loop = !pb.loop"><Icon name="repeat" :size="14" /></button>
        </div>
        <div class="right">
          <button class="zoom mono" :title="'Zoom de la vista previa (rueda del mouse). Botón central: mover la vista. Clic: 100 %'" data-testid="view-zoom" @click="resetView"><Icon name="search" :size="12" /> {{ viewZoom }} %</button>
          <button class="icon-btn" :class="{ on: prefs.smartGuides }" title="Guías inteligentes: imantar al mover y redimensionar a los bordes y al centro (Alt las desactiva mientras arrastras)" data-testid="smart-guides" @click="prefs.update({ smartGuides: !prefs.smartGuides })"><Icon name="ruler" :size="14" /></button>
          <select :value="pb.quality" title="Calidad de la vista previa" data-testid="quality" @change="engine.setQuality(($event.target as HTMLSelectElement).value as Quality)">
            <option v-for="q in qualities" :key="q.v" :value="q.v">{{ q.label }}</option>
          </select>
          <Icon name="vol" :size="13" />
          <input class="master" type="range" min="0" max="200" :value="Math.round((settings?.masterVolume ?? 1) * 100)" title="Volumen general (Master)" data-testid="master-volume" @input="onMaster" />
          <span class="mono dim dur" data-testid="monitor-dur">{{ fmt(tl.duration) }}</span>
        </div>
      </div>
    </div>
  </Panel>
</template>

<style scoped>
.monitor { outline: none; height: 100%; background: var(--monitor-bg); display: flex; flex-direction: column; }
.work { flex: 1; min-height: 0; display: flex; }
.tools { flex: none; width: 38px; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 0; border-right: 1px solid var(--border-subtle); }
.tool { width: 28px; height: 28px; display: grid; place-items: center; border-radius: 4px; }
.tool.on { background: color-mix(in srgb, var(--accent) 20%, transparent); }
.tool:disabled { opacity: 0.35; cursor: not-allowed; }
.crop-ghost { fill: none; stroke: var(--accent); stroke-width: 1; stroke-dasharray: 4 4; vector-effect: non-scaling-stroke; pointer-events: none; opacity: 0.7; }
.crop-grid { fill: none; stroke: #fff; stroke-width: 1; opacity: 0.55; vector-effect: non-scaling-stroke; pointer-events: none; }
.crop-h path { fill: none; vector-effect: non-scaling-stroke; stroke-linecap: square; stroke-linejoin: miter; } /* cap cuadrado: el borde blanco (7) rodea también los extremos del trazo negro (4) */
.crop-h .hit { stroke: transparent; stroke-width: 18; pointer-events: stroke; }
.crop-h .outline { stroke: #fff; stroke-width: 7; pointer-events: none; }
.crop-h .fill { stroke: #000; stroke-width: 4; pointer-events: none; }
.stage.panning, .stage.panning * { cursor: grabbing !important; }
.stage { flex: 1; min-width: 0; min-height: 0; overflow: hidden; container-type: size; display: grid; place-items: center; }
.frame { position: relative; width: calc(min(94cqw, calc(94cqh * var(--ratio))) * var(--zoom, 1)); aspect-ratio: var(--ratio); outline: 1px solid var(--border-subtle); background: #000; }
.gl { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.overlay { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.hover-box { fill: color-mix(in srgb, var(--accent) 12%, transparent); stroke: var(--accent); stroke-width: 1.5; stroke-dasharray: 5 3; vector-effect: non-scaling-stroke; pointer-events: none; }
.box { fill: transparent; stroke: var(--accent); stroke-width: 1.5; vector-effect: non-scaling-stroke; cursor: move; }
.handle { fill: #fff; stroke: var(--accent); stroke-width: 1; vector-effect: non-scaling-stroke; }
.handle.round { fill: var(--accent); stroke: #fff; }
.rot-line { stroke: var(--accent); stroke-width: 1; vector-effect: non-scaling-stroke; }
.anchor { cursor: move; }
.anchor circle { fill: none; stroke: #fff; stroke-width: 1.2; vector-effect: non-scaling-stroke; }
.anchor line { stroke: #fff; stroke-width: 1.2; vector-effect: non-scaling-stroke; }
.guide { stroke: #ff4d8d; stroke-width: 1; vector-effect: non-scaling-stroke; }
.bar { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 4px 10px; flex: none; gap: 8px; }
.tc { cursor: text; font-size: 12px; }
.tc-edit { width: 96px; font-size: 12px; padding: 1px 4px; }
.accent { color: var(--accent); }
.transport { display: flex; align-items: center; gap: 2px; }
.transport .play { width: 30px; color: var(--text); }
.icon-btn.on { color: var(--accent); }
.right { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
.right select { padding: 1px 4px; font-size: 10.5px; }
.zoom { display: inline-flex; align-items: center; gap: 4px; background: none; border: 0; padding: 1px 4px; font-size: 10.5px; color: var(--text-dim); cursor: pointer; white-space: nowrap; flex: none; }
.zoom:hover { color: var(--text); }
.master { width: 70px; accent-color: var(--accent); }
.dur { min-width: 72px; text-align: right; }
</style>
