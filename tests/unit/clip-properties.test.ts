import { describe, expect, it } from 'vitest'
import { parseProject } from '../../src/shared/migrations'
import type { Clip, Project } from '../../src/shared/project-schema'
import * as ops from '../../src/shared/timeline-ops'
import { applyProperties, extractProperties, parseProperties, serializeProperties } from '../../src/shared/clip-properties'

function two(): { a: Clip; b: Clip; p: Project } {
  const p = parseProject({
    formatVersion: 1, app: 'viditor', name: 't', settings: { width: 1920, height: 1080, fps: { num: 30, den: 1 } },
    media: [{ id: 'm1', path: 'a.mp4', kind: 'video', probe: { duration: 10, hasAudio: true } }],
    tracks: [{ id: 'v1', kind: 'video', name: 'V1' }]
  })
  const a = ops.makeClip(p, p.media[0]!, 'v1', 0, 'a')
  const b = ops.makeClip(p, p.media[0]!, 'v1', 20, 'b')
  b.out = 2
  return { a, b, p }
}

describe('copiar y pegar propiedades', () => {
  it('copia transformación, desvanecimientos y audio, y deja fuera pausas, tiempos y fotogramas clave', () => {
    const { a } = two()
    a.transform.x = 120
    a.transform.crop.left = 30
    a.fade = { in: 1, out: 0.5 }
    a.audio.volume = 0.5
    a.keyframes = { x: [{ t: 1, v: 5, ease: 'linear' }] }
    a.holds = [{ id: 'h', at: 1, duration: 1 }]
    const json = serializeProperties(a)
    expect(json).not.toMatch(/holds|keyframes|"start"|"in":\s*0,\s*"out"|mediaId/)
    const data = parseProperties(json)
    expect(data?.properties.transform?.x).toBe(120)
    expect(data?.properties.fade).toEqual({ in: 1, out: 0.5 })
  })

  it('al pegar cambia solo esas propiedades, quita la animación de las que llegan y limita los desvanecimientos', () => {
    const { a, b } = two()
    a.transform.x = 120
    a.transform.rotation = 15
    a.transform.crop = { left: 10, top: 0, right: 0, bottom: 0 }
    a.fade = { in: 5, out: 0 }
    a.audio.muted = true
    b.keyframes = { x: [{ t: 0, v: 1, ease: 'linear' }], y: [{ t: 0, v: 2, ease: 'linear' }] }
    b.holds = [{ id: 'h', at: 1, duration: 1 }]
    applyProperties(b, extractProperties(a))
    expect(b.transform.x).toBe(120)
    expect(b.transform.rotation).toBe(15)
    expect(b.transform.crop.left).toBe(10)
    expect(b.audio.muted).toBe(true)
    expect(b.fade.in).toBe(ops.clipDuration(b)) // 5 s no caben en un clip de 2 s + 1 s de pausa: 3 s
    expect(b.keyframes.x).toBeUndefined()
    expect(b.keyframes.y).toBeUndefined() // el JSON trae toda la transformación, `y` incluida
  })

  it('rechaza texto que no sea el JSON de propiedades', () => {
    expect(parseProperties('hola')).toBeNull()
    expect(parseProperties('{"kind":"otra-cosa"}')).toBeNull()
  })

  it('acepta un JSON parcial escrito a mano', () => {
    const { b } = two()
    const data = parseProperties('{"kind":"viditor-clip-properties","version":1,"properties":{"transform":{"opacity":0.4}}}')
    expect(data).not.toBeNull()
    applyProperties(b, data!)
    expect(b.transform.opacity).toBe(0.4)
    expect(b.transform.scaleX).toBe(1)
  })
})
