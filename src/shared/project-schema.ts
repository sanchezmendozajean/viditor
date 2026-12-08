import { z } from 'zod'

export const FORMAT_VERSION = 1

const fps = z.object({ num: z.number().int().positive(), den: z.number().int().positive() })
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/)

export const importModeSchema = z.enum(['ask', 'reference', 'copy', 'move'])
export type ImportMode = z.infer<typeof importModeSchema>

export const settingsSchema = z.object({
  width: z.number().int().min(16).max(16384),
  height: z.number().int().min(16).max(16384),
  fps,
  sampleRate: z.number().int().positive().default(48000),
  background: color.default('#000000'),
  importMode: importModeSchema.default('ask'),
  masterVolume: z.number().min(0).default(1)
})

export const probeSchema = z.object({
  duration: z.number().min(0),
  width: z.number().int().optional(),
  height: z.number().int().optional(),
  fps: fps.optional(),
  hasAudio: z.boolean().default(false),
  videoCodec: z.string().optional(),
  audioCodec: z.string().optional(),
  rotation: z.number().default(0),
  pixFmt: z.string().optional(),
  /** Mayor separación (s) entre fotogramas clave en los primeros minutos; muy alta = buscar es lento (se usa proxy) */
  keyGap: z.number().optional()
})

export const mediaSchema = z.object({
  id: z.string(),
  path: z.string().default(''),
  storage: z.enum(['project', 'external']).default('project'),
  /** `text` y `shape` son recursos generados: no tienen archivo; sus propiedades viven en cada clip (`clip.generator`). */
  kind: z.enum(['video', 'audio', 'image', 'text', 'shape']),
  /** Nombre visible de un recurso generado (los archivos usan su nombre de archivo). */
  name: z.string().optional(),
  binId: z.string().nullable().default(null),
  probe: probeSchema.optional(),
  proxy: z.string().optional()
})

export const binSchema = z.object({ id: z.string(), name: z.string(), parentId: z.string().nullable().default(null) })

export const trackSchema = z.object({
  id: z.string(),
  kind: z.enum(['video', 'audio']),
  name: z.string(),
  color: color.optional(),
  hidden: z.boolean().default(false),
  locked: z.boolean().default(false),
  height: z.number().default(64),
  volume: z.number().min(0).default(1),
  muted: z.boolean().default(false),
  solo: z.boolean().default(false)
})

/**
 * Fotograma clave. `t` está en segundos del MEDIO FUENTE (no de la línea de tiempo): así recortar o dividir
 * un clip no desplaza la animación respecto al contenido. `ease` rige el tramo que empieza en este fotograma.
 */
export const keyframeSchema = z.object({
  t: z.number().min(0),
  v: z.number(),
  ease: z.enum(['linear', 'smooth', 'hold']).default('linear')
})
export type Keyframe = z.infer<typeof keyframeSchema>

const stroke = z.object({ enabled: z.boolean().default(false), color: color.default('#000000'), width: z.number().min(0).default(4) })
const shadow = z.object({
  enabled: z.boolean().default(false),
  color: color.default('#000000'),
  opacity: z.number().min(0).max(1).default(0.6),
  blur: z.number().min(0).default(8),
  offsetX: z.number().default(4),
  offsetY: z.number().default(4)
})
export const DEFAULT_STROKE = { enabled: false, color: '#000000', width: 4 }
/** Fondo del texto: un rectángulo (con esquinas redondeadas) detrás, con margen interior horizontal y vertical. */
const textBackground = z.object({
  enabled: z.boolean().default(false),
  color: color.default('#000000'),
  opacity: z.number().min(0).max(1).default(1),
  padX: z.number().min(0).default(24),
  padY: z.number().min(0).default(12),
  radius: z.number().min(0).default(12)
})
export const DEFAULT_TEXT_BG = { enabled: false, color: '#000000', opacity: 1, padX: 24, padY: 12, radius: 12 }
export const DEFAULT_SHADOW = { enabled: false, color: '#000000', opacity: 0.6, blur: 8, offsetX: 4, offsetY: 4 }

/** Texto: se dibuja en un cuadro de `boxWidth × boxHeight` px del proyecto (con ajuste de línea y alineación). */
export const textGeneratorSchema = z.object({
  type: z.literal('text'),
  text: z.string().default('Texto'),
  fontFamily: z.string().default('Source Sans 3'),
  fontSize: z.number().min(1).default(96),
  bold: z.boolean().default(false),
  italic: z.boolean().default(false),
  align: z.enum(['left', 'center', 'right']).default('center'),
  lineHeight: z.number().min(0.5).default(1.2),
  color: color.default('#ffffff'),
  stroke: stroke.default(DEFAULT_STROKE),
  shadow: shadow.default(DEFAULT_SHADOW),
  /** Fondo detrás del texto. Con fondo, la sombra se aplica al fondo y no a las letras. */
  background: textBackground.default(DEFAULT_TEXT_BG),
  /** El cuadro se ajusta a los píxeles visibles del texto (y se recalcula al editarlo). Si es false, manda `boxWidth × boxHeight`. */
  autoFit: z.boolean().default(false),
  boxWidth: z.number().min(1).default(800),
  boxHeight: z.number().min(1).default(160)
})

/** Rectángulo (con esquinas redondeadas opcionales) de `width × height` px del proyecto. */
export const rectGeneratorSchema = z.object({
  type: z.literal('rectangle'),
  width: z.number().min(1).default(400),
  height: z.number().min(1).default(240),
  fillEnabled: z.boolean().default(true),
  fill: color.default('#4f8cff'),
  radius: z.number().min(0).default(0),
  stroke: stroke.default(DEFAULT_STROKE),
  shadow: shadow.default(DEFAULT_SHADOW)
})

export const generatorSchema = z.discriminatedUnion('type', [textGeneratorSchema, rectGeneratorSchema])
export type Generator = z.infer<typeof generatorSchema>
export type TextGenerator = z.infer<typeof textGeneratorSchema>
export type RectGenerator = z.infer<typeof rectGeneratorSchema>

/**
 * Pausa (congelado) de un clip: la imagen queda quieta en el instante `at` del MEDIO FUENTE (s) durante `duration` s
 * de línea de tiempo, con el audio en silencio, y luego el clip continúa. Alarga el clip (ver `clip-time.ts`).
 * Como `at` está en tiempo de fuente, recortar o dividir el clip no mueve la pausa respecto al contenido.
 */
export const holdSchema = z.object({ id: z.string(), at: z.number().min(0), duration: z.number().positive() })
export type Hold = z.infer<typeof holdSchema>

export const clipSchema = z.object({
  id: z.string(),
  mediaId: z.string(),
  trackId: z.string(),
  start: z.number().min(0),
  in: z.number().min(0),
  out: z.number().min(0),
  speed: z.number().default(1),
  name: z.string(),
  color: color.nullable().default(null),
  enabled: z.boolean().default(true),
  transform: z
    .object({
      fit: z.enum(['fit', 'fill', 'stretch', 'none']).default('fit'),
      x: z.number().default(0),
      y: z.number().default(0),
      scaleX: z.number().default(1),
      scaleY: z.number().default(1),
      lockAspect: z.boolean().default(true),
      rotation: z.number().default(0),
      flipH: z.boolean().default(false),
      flipV: z.boolean().default(false),
      anchorX: z.number().default(0.5),
      anchorY: z.number().default(0.5),
      opacity: z.number().min(0).max(1).default(1),
      crop: z
        .object({ left: z.number(), top: z.number(), right: z.number(), bottom: z.number() })
        .default({ left: 0, top: 0, right: 0, bottom: 0 })
    })
    .default({
      fit: 'fit', x: 0, y: 0, scaleX: 1, scaleY: 1, lockAspect: true, rotation: 0,
      flipH: false, flipV: false, anchorX: 0.5, anchorY: 0.5, opacity: 1,
      crop: { left: 0, top: 0, right: 0, bottom: 0 }
    }),
  audio: z
    .object({
      volume: z.number().default(1),
      muted: z.boolean().default(false),
      fadeIn: z.number().default(0),
      fadeOut: z.number().default(0)
    })
    .default({ volume: 1, muted: false, fadeIn: 0, fadeOut: 0 }),
  /**
   * Desvanecimiento visual de entrada/salida (s): el alfa del clip sube de 0 a 1 al entrar y baja de 1 a 0 al salir.
   * Es un parámetro aparte de `transform.opacity` (se multiplica con ella). 0 = sin desvanecimiento.
   */
  fade: z.object({ in: z.number().min(0).default(0), out: z.number().min(0).default(0) }).default({ in: 0, out: 0 }),
  /** Pausas del clip, ordenadas por `at`. Cada una alarga el clip su `duration`. */
  holds: z.array(holdSchema).default([]),
  /** Animación por propiedad (`x`, `y`, `scaleX`, `scaleY`, `rotation`, `opacity`, `volume`); ver `keyframes.ts` */
  keyframes: z.record(z.string(), z.array(keyframeSchema)).default({}),
  /** Solo en clips de texto/forma: qué se dibuja. Posición, escala, rotación y opacidad usan `transform`. */
  generator: generatorSchema.optional()
})

export const transitionSchema = z.object({
  id: z.string(),
  trackId: z.string(),
  /** Clip que sale; null = la transición empieza «desde nada» (capa transparente) */
  leaveClipId: z.string().nullable(),
  /** Clip que entra; null = la transición termina «hacia nada» */
  enterClipId: z.string().nullable(),
  transitionRef: z.string().regex(/^(builtin|user|project):.+/),
  duration: z.number().positive(),
  params: z.record(z.string(), z.unknown()).default({}),
  seed: z.number().int().default(1),
  audio: z.enum(['crossfade', 'cut', 'none']).optional()
})

export const markerSchema = z.object({ time: z.number().min(0), label: z.string(), color: color.optional() })

export const projectSchema = z.object({
  formatVersion: z.number().int().min(1),
  app: z.literal('viditor'),
  name: z.string().min(1),
  settings: settingsSchema,
  bins: z.array(binSchema).default([]),
  media: z.array(mediaSchema).default([]),
  tracks: z.array(trackSchema).default([]),
  clips: z.array(clipSchema).default([]),
  transitions: z.array(transitionSchema).default([]),
  markers: z.array(markerSchema).default([]),
  view: z
    .object({
      zoom: z.number().default(80),
      scroll: z.number().default(0),
      playhead: z.number().default(0),
      workspace: z.string().default('edit')
    })
    .default({ zoom: 80, scroll: 0, playhead: 0, workspace: 'edit' })
})

export type Project = z.infer<typeof projectSchema>
export type ProjectSettings = z.infer<typeof settingsSchema>
export type MediaItem = z.infer<typeof mediaSchema>
export type MediaBin = z.infer<typeof binSchema>
export type Probe = z.infer<typeof probeSchema>

export const RESOLUTION_PRESETS = [
  { label: '1920 × 1080 (Full HD)', width: 1920, height: 1080 },
  { label: '3840 × 2160 (4K)', width: 3840, height: 2160 },
  { label: '2560 × 1440', width: 2560, height: 1440 },
  { label: '1280 × 720', width: 1280, height: 720 },
  { label: '1080 × 1920 (vertical)', width: 1080, height: 1920 },
  { label: '1080 × 1080 (cuadrado)', width: 1080, height: 1080 }
] as const

export const FPS_PRESETS = [
  { label: '23,976', num: 24000, den: 1001 },
  { label: '24', num: 24, den: 1 },
  { label: '25', num: 25, den: 1 },
  { label: '29,97', num: 30000, den: 1001 },
  { label: '30', num: 30, den: 1 },
  { label: '50', num: 50, den: 1 },
  { label: '59,94', num: 60000, den: 1001 },
  { label: '60', num: 60, den: 1 }
] as const

export type Clip = z.infer<typeof clipSchema>
export type Track = z.infer<typeof trackSchema>
export type Transition = z.infer<typeof transitionSchema>
export type Marker = z.infer<typeof markerSchema>
