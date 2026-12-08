/**
 * Tiempo de un clip con pausas (congelados). Una pausa detiene el clip en el instante `at` de su MEDIO FUENTE
 * durante `duration` s de la línea de tiempo (la imagen queda quieta y el audio en silencio) y luego continúa.
 * Por eso el clip dura `(out - in) / speed + Σ pausas`.
 *
 * Todas las funciones son puras y las comparten la vista previa, la exportación, el audio y la interfaz.
 */
import type { Clip, Hold } from './project-schema'

const EPS = 1e-6

/** Pausas vigentes del clip (con `at` dentro de [in, out]), ordenadas por su posición en el medio. */
export function holdsOf(c: Clip): Hold[] {
  return (c.holds ?? []).filter((h) => h.at >= c.in - EPS && h.at <= c.out + EPS).sort((a, b) => a.at - b.at)
}

/** Tiempo total detenido (s). */
export const holdTime = (c: Clip): number => holdsOf(c).reduce((a, h) => a + h.duration, 0)

export const clipDuration = (c: Clip): number => (c.out - c.in) / (c.speed || 1) + holdTime(c)
export const clipEnd = (c: Clip): number => c.start + clipDuration(c)

export interface HoldSpan {
  hold: Hold
  /** Instante absoluto de la línea de tiempo en que empieza y termina la pausa */
  start: number
  end: number
}

/** Dónde cae cada pausa en la línea de tiempo (ya contando las pausas anteriores). */
export function holdSpans(c: Clip): HoldSpan[] {
  const speed = c.speed || 1
  let paused = 0
  return holdsOf(c).map((hold) => {
    const start = c.start + (hold.at - c.in) / speed + paused
    paused += hold.duration
    return { hold, start, end: start + hold.duration }
  })
}

/** Pausa en curso en el instante `t`, si la hay. */
export function holdAt(c: Clip, t: number): HoldSpan | undefined {
  return holdSpans(c).find((s) => t >= s.start - 1e-9 && t < s.end - 1e-9)
}

/** ¿El clip está detenido en `t`? (imagen congelada y audio en silencio) */
export const isHeld = (c: Clip, t: number): boolean => holdAt(c, t) !== undefined

/** Tiempo del medio fuente que se muestra en el instante `t` de la línea de tiempo (acotado al clip). */
export function sourceTimeAt(c: Clip, t: number): number {
  let played = t - c.start
  for (const s of holdSpans(c)) {
    if (t < s.start - 1e-9) break
    if (t < s.end - 1e-9) return s.hold.at
    played -= s.hold.duration
  }
  const s = c.in + played * (c.speed || 1)
  return Math.min(c.out, Math.max(c.in, s))
}

/** Instante de la línea de tiempo en que se muestra el tiempo de fuente `s` (el de una pausa cae al empezar). */
export function timelineTimeOf(c: Clip, s: number): number {
  const before = holdsOf(c)
    .filter((h) => h.at < s - EPS)
    .reduce((a, h) => a + h.duration, 0)
  return c.start + (s - c.in) / (c.speed || 1) + before
}

export interface PlaySegment {
  /** Tramo en que el clip avanza (sin las pausas): de `t0` a `t1` en la línea de tiempo, empezando en `src0` del medio */
  t0: number
  t1: number
  src0: number
}

/** Tramos en que el clip realmente avanza. Sin pausas es uno solo. El audio se decodifica por tramos. */
export function playSegments(c: Clip): PlaySegment[] {
  const out: PlaySegment[] = []
  let t = c.start
  let src = c.in
  for (const s of holdSpans(c)) {
    if (s.start > t + 1e-9) out.push({ t0: t, t1: s.start, src0: src })
    t = s.end
    src = s.hold.at
  }
  const end = clipEnd(c)
  if (end > t + 1e-9) out.push({ t0: t, t1: end, src0: src })
  return out
}

/**
 * Quita los primeros `u` s (de línea de tiempo) del clip: adelanta `in` y recorta las pausas que cubría.
 * No mueve `start`: lo hace el llamador.
 */
export function cutHead(c: Clip, u: number): void {
  const speed = c.speed || 1
  let paused = 0
  let partialAt: number | null = null
  const keep: Hold[] = []
  for (const h of holdsOf(c)) {
    const s = (h.at - c.in) / speed + paused
    const e = s + h.duration
    if (partialAt === null && u >= e - EPS) {
      paused += h.duration // pausa consumida por completo
      continue
    }
    if (partialAt === null && u > s + EPS) {
      h.duration = e - u // el recorte cae dentro de la pausa: queda lo que falta
      partialAt = h.at
    }
    keep.push(h)
  }
  c.in = partialAt ?? c.in + (u - paused) * speed
  c.holds = keep
}

/**
 * Deja solo los primeros `keepLen` s (de línea de tiempo) del clip: mueve `out` y descarta o recorta las pausas
 * que quedan fuera. Con `keepLen` mayor que la duración actual, alarga el clip (las pausas se conservan).
 */
export function cutTail(c: Clip, keepLen: number): void {
  const speed = c.speed || 1
  let paused = 0
  let newOut: number | null = null
  const kept: Hold[] = []
  for (const h of holdsOf(c)) {
    if (newOut !== null) continue // posterior al corte
    const s = (h.at - c.in) / speed + paused
    const e = s + h.duration
    if (keepLen <= s + EPS) {
      newOut = c.in + (keepLen - paused) * speed
    } else if (keepLen < e - EPS) {
      h.duration = keepLen - s // el corte cae dentro de la pausa
      kept.push(h)
      newOut = h.at
    } else {
      kept.push(h)
      paused += h.duration
    }
  }
  c.out = Math.max(c.in, newOut ?? c.in + (keepLen - paused) * speed)
  c.holds = kept
}
