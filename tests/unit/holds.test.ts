import { describe, expect, it } from 'vitest'
import { parseProject } from '../../src/shared/migrations'
import type { Clip, Project } from '../../src/shared/project-schema'
import * as ops from '../../src/shared/timeline-ops'
import { holdAt, isHeld, playSegments, sourceTimeAt, timelineTimeOf } from '../../src/shared/clip-time'
import { buildFrame, clipGainAt, drawOps } from '../../src/shared/render-model'

let n = 0
const newId: ops.IdGen = (p) => `${p}${++n}`

function project(): Project {
  return parseProject({
    formatVersion: 1,
    app: 'viditor',
    name: 't',
    settings: { width: 1920, height: 1080, fps: { num: 30, den: 1 } },
    media: [{ id: 'm1', path: 'media/a.mp4', storage: 'project', kind: 'video', probe: { duration: 10, hasAudio: true, width: 1920, height: 1080 } }],
    tracks: [
      { id: 'v2', kind: 'video', name: 'V2' },
      { id: 'v1', kind: 'video', name: 'V1' }
    ]
  })
}
function add(p: Project, id: string, start: number, track = 'v1'): Clip {
  const c = ops.makeClip(p, p.media[0]!, track, start, id)
  ops.placeClips(p, [c], 'overwrite', newId)
  return c
}
const clip = (p: Project, id: string): Clip => p.clips.find((c) => c.id === id) as Clip

describe('pausas: modelo de tiempo', () => {
  it('un proyecto sin pausas se comporta como antes', () => {
    const p = project()
    const a = add(p, 'a', 2)
    expect(a.holds).toEqual([])
    expect(ops.clipDuration(a)).toBe(10)
    expect(sourceTimeAt(a, 5)).toBe(3)
    expect(playSegments(a)).toEqual([{ t0: 2, t1: 12, src0: 0 }])
  })

  it('agregar una pausa alarga el clip y congela la imagen', () => {
    const p = project()
    const a = add(p, 'a', 0)
    const r = ops.addHold(p, 'a', 4, 2, newId)
    expect(r.ok).toBe(true)
    expect(ops.clipDuration(a)).toBe(12)
    expect(sourceTimeAt(a, 3)).toBe(3) // antes
    expect(sourceTimeAt(a, 4)).toBe(4) // empieza la pausa
    expect(sourceTimeAt(a, 5.9)).toBe(4) // detenido
    expect(sourceTimeAt(a, 6)).toBe(4) // reanuda desde el mismo fotograma
    expect(sourceTimeAt(a, 7)).toBe(5)
    expect(isHeld(a, 5)).toBe(true)
    expect(isHeld(a, 6.5)).toBe(false)
    expect(holdAt(a, 5)?.start).toBe(4)
    expect(playSegments(a)).toEqual([
      { t0: 0, t1: 4, src0: 0 },
      { t0: 6, t1: 12, src0: 4 }
    ])
    expect(timelineTimeOf(a, 4)).toBe(4) // un fotograma clave en la pausa cae al empezar
    expect(timelineTimeOf(a, 5)).toBe(7)
  })

  it('empuja a los clips siguientes de la pista pero no toca otras pistas', () => {
    const p = project()
    add(p, 'a', 0)
    add(p, 'b', 10)
    add(p, 'o', 8, 'v2')
    ops.addHold(p, 'a', 3, 1.5, newId)
    expect(clip(p, 'b').start).toBe(11.5)
    expect(clip(p, 'o').start).toBe(8)
  })

  it('en el vídeo de otra pista el fotograma sigue avanzando mientras este se detiene', () => {
    const p = project()
    add(p, 'a', 0, 'v1')
    add(p, 'o', 0, 'v2')
    ops.addHold(p, 'a', 3, 2, newId)
    const at = (t: number): Record<string, number> => Object.fromEntries(drawOps(buildFrame(p, t)).map((o) => [o.clipId, o.sourceTime]))
    expect(at(3.5)).toEqual({ a: 3, o: 3.5 })
    expect(at(4.5)).toEqual({ a: 3, o: 4.5 })
    expect(at(5.5)).toEqual({ a: 3.5, o: 5.5 })
  })

  it('el audio calla durante la pausa', () => {
    const p = project()
    const a = add(p, 'a', 0)
    ops.addHold(p, 'a', 3, 2, newId)
    expect(clipGainAt(a, 2.9)).toBe(1)
    expect(clipGainAt(a, 4)).toBe(0)
    expect(clipGainAt(a, 5)).toBe(1)
  })

  it('rechaza pausas fuera del clip o sobre otra pausa', () => {
    const p = project()
    add(p, 'a', 2)
    expect(ops.addHold(p, 'a', 1, 1, newId).ok).toBe(false)
    expect(ops.addHold(p, 'a', 12, 1, newId).ok).toBe(false)
    expect(ops.addHold(p, 'a', 5, 1, newId).ok).toBe(true)
    expect(ops.addHold(p, 'a', 5.5, 1, newId).ok).toBe(false)
  })

  it('cambiar la duración o quitar la pausa reajusta a los siguientes', () => {
    const p = project()
    add(p, 'a', 0)
    add(p, 'b', 10)
    const r = ops.addHold(p, 'a', 3, 1, newId)
    const id = r.ok ? r.id : ''
    ops.setHoldDuration(p, 'a', id, 3)
    expect(clip(p, 'b').start).toBe(13)
    ops.removeHold(p, 'a', id)
    expect(clip(p, 'b').start).toBe(10)
    expect(ops.clipDuration(clip(p, 'a'))).toBe(10)
  })

  it('mover una pausa no cambia el largo del clip', () => {
    const p = project()
    add(p, 'a', 0)
    add(p, 'b', 10)
    const r = ops.addHold(p, 'a', 3, 2, newId)
    const id = r.ok ? r.id : ''
    expect(ops.setHoldTime(p, 'a', id, 6)).toBe(6)
    expect(ops.clipDuration(clip(p, 'a'))).toBe(12)
    expect(clip(p, 'b').start).toBe(12)
    expect(sourceTimeAt(clip(p, 'a'), 7)).toBe(6)
  })
})

describe('pausas: recortar y dividir', () => {
  it('dividir fuera de una pausa reparte las pausas entre los fragmentos', () => {
    const p = project()
    add(p, 'a', 0)
    ops.addHold(p, 'a', 2, 1, newId)
    ops.addHold(p, 'a', 6, 2, newId) // en la línea de tiempo, tras la primera: empieza en 7
    const whole: Clip = JSON.parse(JSON.stringify(clip(p, 'a')))
    const right = ops.splitClip(p, 'a', 5, newId) as string
    expect(ops.clipDuration(clip(p, 'a'))).toBeCloseTo(5)
    expect(clip(p, 'a').holds).toHaveLength(1)
    expect(clip(p, right).holds).toHaveLength(1)
    expect(clip(p, right).start).toBe(5)
    expect(ops.clipDuration(clip(p, right))).toBeCloseTo(13 - 5)
    // Dividir no cambia lo que se ve en ningún instante
    for (const t of [0, 1.5, 2.5, 4.9]) expect(sourceTimeAt(clip(p, 'a'), t)).toBeCloseTo(sourceTimeAt(whole, t))
    for (const t of [5, 6.5, 7.5, 8.2, 12.9]) expect(sourceTimeAt(clip(p, right), t)).toBeCloseTo(sourceTimeAt(whole, t))
  })

  it('dividir en medio de una pausa la parte entre ambos fragmentos', () => {
    const p = project()
    add(p, 'a', 0)
    ops.addHold(p, 'a', 4, 2, newId)
    const right = ops.splitClip(p, 'a', 5, newId) as string
    const l = clip(p, 'a')
    const r = clip(p, right)
    expect(ops.clipDuration(l)).toBeCloseTo(5) // 4 s de video + 1 s de pausa
    expect(ops.clipDuration(r)).toBeCloseTo(7) // 1 s de pausa + 6 s de video
    expect(sourceTimeAt(l, 4.5)).toBe(4)
    expect(sourceTimeAt(r, 5.5)).toBe(4)
    expect(sourceTimeAt(r, 6.5)).toBe(4.5)
  })

  it('recortar el inicio dentro de una pausa deja lo que falta de ella', () => {
    const p = project()
    add(p, 'a', 0)
    ops.addHold(p, 'a', 4, 2, newId)
    ops.trimClip(p, 'a', 'start', 5)
    const a = clip(p, 'a')
    expect(a.in).toBe(4)
    expect(a.holds[0]?.duration).toBeCloseTo(1)
    expect(ops.clipDuration(a)).toBeCloseTo(1 + 6)
  })

  it('recortar el final antes de la pausa la descarta; alargar no consume pausas', () => {
    const p = project()
    add(p, 'a', 0)
    ops.addHold(p, 'a', 6, 2, newId)
    ops.trimClip(p, 'a', 'end', 5)
    expect(clip(p, 'a').holds).toHaveLength(0)
    expect(clip(p, 'a').out).toBe(5)
    const q = project()
    add(q, 'a', 0)
    ops.trimClip(q, 'a', 'end', 8) // acorta a 8 s
    ops.addHold(q, 'a', 2, 1, newId)
    ops.trimClip(q, 'a', 'end', 9) // 9 s de línea de tiempo = 8 s de video + 1 de pausa
    expect(clip(q, 'a').out).toBe(8)
    ops.trimClip(q, 'a', 'end', 11) // alarga 2 s más de video
    expect(clip(q, 'a').out).toBe(10)
  })

  it('la duración máxima al alargar respeta el medio fuente', () => {
    const p = project()
    add(p, 'a', 0)
    ops.trimClip(p, 'a', 'end', 6)
    ops.addHold(p, 'a', 2, 3, newId)
    const end = ops.trimClip(p, 'a', 'end', 100) as number
    expect(end).toBeCloseTo(10 + 3) // 10 s del medio + 3 s de pausa
    expect(clip(p, 'a').out).toBe(10)
  })

  it('eliminar el clip cerrando el hueco usa su duración con pausas', () => {
    const p = project()
    add(p, 'a', 0)
    add(p, 'b', 10)
    ops.addHold(p, 'a', 3, 2, newId)
    ops.deleteClips(p, ['a'], true)
    expect(clip(p, 'b').start).toBe(0)
  })
})
