/**
 * «Copiar propiedades» / «Pegar propiedades»: las propiedades de un clip que se pueden llevar a otro como JSON de texto.
 * Solo viajan las que describen CÓMO se ve y suena el clip (transformación, desvanecimientos, audio). Quedan fuera lo que
 * depende de su contenido o de su sitio: posición y duración en la línea de tiempo, recorte de tiempo (`in`/`out`), medio,
 * pausas, fotogramas clave (sus tiempos son del medio fuente) y los datos de texto/forma.
 */
import { z } from 'zod'
import { clipSchema, type Clip } from './project-schema'
import { KEY_PROPS } from './keyframes'
import { clipDuration } from './clip-time'

export const CLIP_PROPERTIES_KIND = 'viditor-clip-properties'

const transform = clipSchema.shape.transform.unwrap()

export const clipPropertiesSchema = z.object({
  kind: z.literal(CLIP_PROPERTIES_KIND),
  version: z.literal(1),
  properties: z.object({
    transform: transform.partial().optional(),
    fade: clipSchema.shape.fade.unwrap().partial().optional(),
    audio: clipSchema.shape.audio.unwrap().partial().optional()
  })
})
export type ClipProperties = z.infer<typeof clipPropertiesSchema>

/** Propiedades transferibles del clip, ya en forma de JSON (copia profunda). */
export function extractProperties(c: Clip): ClipProperties {
  return {
    kind: CLIP_PROPERTIES_KIND,
    version: 1,
    properties: {
      transform: JSON.parse(JSON.stringify(c.transform)),
      fade: { in: c.fade?.in ?? 0, out: c.fade?.out ?? 0 },
      audio: { ...c.audio }
    }
  }
}

export const serializeProperties = (c: Clip): string => JSON.stringify(extractProperties(c), null, 2)

/** Lee el texto pegado; devuelve null si no es el JSON de propiedades de un clip. */
export function parseProperties(text: string): ClipProperties | null {
  try {
    const r = clipPropertiesSchema.safeParse(JSON.parse(text))
    return r.success ? r.data : null
  } catch {
    return null
  }
}

/**
 * Aplica las propiedades al clip. Lo que traen sustituye al valor actual, y si el clip tenía animada una propiedad que
 * llega, la animación se quita (si no, el valor pegado no se vería). Los desvanecimientos se limitan a la duración del clip.
 */
export function applyProperties(c: Clip, data: ClipProperties): void {
  const { transform: t, fade, audio } = data.properties
  if (t) {
    const { crop, ...rest } = t
    Object.assign(c.transform, rest)
    if (crop) c.transform.crop = { ...c.transform.crop, ...crop }
    for (const k of KEY_PROPS) if (k !== 'volume' && k in t) delete c.keyframes[k]
  }
  const dur = clipDuration(c)
  if (fade) {
    c.fade ??= { in: 0, out: 0 }
    if (fade.in !== undefined) c.fade.in = Math.min(dur, fade.in)
    if (fade.out !== undefined) c.fade.out = Math.min(dur, fade.out)
  }
  if (audio) {
    Object.assign(c.audio, audio)
    c.audio.fadeIn = Math.min(dur, c.audio.fadeIn)
    c.audio.fadeOut = Math.min(dur, c.audio.fadeOut)
    if (audio.volume !== undefined) delete c.keyframes.volume
  }
}
