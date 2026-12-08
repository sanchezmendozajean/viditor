import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import ffmpegPath from 'ffmpeg-static'
import ffprobe from 'ffprobe-static'

const root = resolve(import.meta.dirname, '../..')
let work: string
let app: ElectronApplication
let page: Page
let vdproj: string

interface SavedClip { id: string; start: number; in: number; out: number; holds: { at: number; duration: number }[]; transform: { opacity: number } }
const saved = (): { clips: SavedClip[] } => JSON.parse(readFileSync(vdproj, 'utf8'))
async function save(): Promise<void> {
  await page.keyboard.press('Control+s')
  await expect(page.getByTestId('statusbar')).toContainText('Guardado')
  await page.waitForTimeout(150)
}

test.beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), 'viditor-e2e-holds-'))
  const src = join(work, 'src')
  mkdirSync(src, { recursive: true })
  // El primero cambia en cada fotograma (se nota si se congela); el segundo es de color liso
  const videos = ['mandelbrot=s=320x180:r=30', 'color=c=blue:s=320x180:r=30'].map((c, i) => {
    const f = join(src, `clip${i + 1}.mp4`)
    execFileSync(
      ffmpegPath as string,
      ['-v', 'error', '-y', '-f', 'lavfi', '-i', c, '-f', 'lavfi', '-i', 'sine=frequency=440:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f],
      { stdio: 'pipe' }
    )
    return f
  })
  const env = { ...process.env } as Record<string, string>
  delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({ args: [root, `--user-data-dir=${join(work, 'u')}`], env })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  const parent = join(work, 'projects')
  mkdirSync(parent)
  await page.getByTestId('new-project').click()
  await page.getByTestId('np-name').fill('Pausas')
  await page.getByTestId('np-dir').fill(parent)
  await page.getByTestId('np-create').click()
  await expect(page.getByTestId('timeline')).toBeVisible()
  vdproj = join(parent, 'Pausas', 'Pausas.vdproj')
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: paths })) as unknown as typeof dialog.showOpenDialog
  }, videos)
  await page.getByTestId('import-btn').click()
  await page.getByTestId('import-reference').check()
  await page.getByTestId('import-confirm').click()
  await expect(page.getByTestId('media-item')).toHaveCount(2)
})

test.afterAll(async () => {
  await app.close()
  rmSync(work, { recursive: true, force: true })
})

test('pausas: ventana flotante, menú contextual y empuje de los clips siguientes', async () => {
  const items = page.getByTestId('media-item')
  // El doble clic previsualiza; se inserta con el menú contextual de Recursos (al final del contenido)
  for (const i of [0, 1]) {
    await items.nth(i).click({ button: 'right' })
    await page.getByTestId('context-menu').getByText('Insertar al final del contenido').click()
  }
  const clips = page.getByTestId('row-V1').getByTestId('clip')
  await expect(clips).toHaveCount(2)

  // Sin clip seleccionado la ventana lo indica y no deja agregar
  await clips.first().click()
  await page.getByTestId('holds-open').click()
  const win = page.getByTestId('holds-window')
  await expect(win).toBeVisible()
  await expect(page.getByTestId('holds-empty')).toBeVisible()

  // El cabezal en 1 s sobre el primer clip: se puede agregar
  await page.keyboard.press('Home')
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('monitor-tc')).toHaveText('00:00:01:00')
  await page.getByTestId('holds-add').click()
  await expect(page.getByTestId('hold-row')).toHaveCount(1)
  await expect(page.getByTestId('clip-hold')).toHaveCount(1)
  await save()
  let s = saved().clips.sort((a, b) => a.start - b.start)
  expect(s[0]!.holds).toHaveLength(1)
  expect(s[0]!.holds[0]!.at).toBeCloseTo(1, 2)
  expect(s[0]!.holds[0]!.duration).toBeCloseTo(1, 2)
  expect(s[1]!.start).toBeCloseTo(4, 2) // el segundo clip se empujó 1 s

  // Con el cabezal fuera del clip seleccionado el botón se desactiva
  await page.keyboard.press('End')
  await expect(page.getByTestId('holds-add')).toBeDisabled()

  // Menú contextual del segundo clip: agrega una pausa y la ventana pasa a mostrar las de ese clip
  await clips.nth(1).click({ button: 'right', position: { x: 60, y: 20 } })
  await page.getByTestId('context-menu').getByText('Agrega una pausa aquí').click()
  await expect(page.getByTestId('hold-row')).toHaveCount(1)
  await save()
  s = saved().clips.sort((a, b) => a.start - b.start)
  expect(s[1]!.holds).toHaveLength(1)

  // Cambiar la duración desde la ventana alarga el clip (y mover una pausa no cambia el largo)
  await page.getByTestId('hold-duration').first().dblclick()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('2.5')
  await page.keyboard.press('Enter')
  await save()
  s = saved().clips.sort((a, b) => a.start - b.start)
  expect(s[1]!.holds[0]!.duration).toBeCloseTo(2.5, 2)

  // Seleccionar el primer clip vuelve a mostrar su pausa; quitarla devuelve el clip siguiente
  await clips.first().click()
  await expect(page.getByTestId('hold-row')).toHaveCount(1)
  await expect(page.getByTestId('hold-start').first()).toContainText('1.00')
  await page.getByTestId('hold-remove').click()
  await expect(page.getByTestId('hold-row')).toHaveCount(0)
  await save()
  s = saved().clips.sort((a, b) => a.start - b.start)
  expect(s[0]!.holds).toHaveLength(0)
  expect(s[1]!.start).toBeCloseTo(3, 2)

  // La ventana se mueve arrastrando su barra y se cierra
  const bar = win.locator('header')
  const before = (await win.boundingBox())!
  const bb = (await bar.boundingBox())!
  await page.mouse.move(bb.x + 60, bb.y + 10)
  await page.mouse.down()
  await page.mouse.move(bb.x + 20, bb.y + 90, { steps: 5 })
  await page.mouse.up()
  const after = (await win.boundingBox())!
  expect(after.x).toBeLessThan(before.x - 20)
  expect(after.y).toBeGreaterThan(before.y + 60)
  await page.getByTestId('holds-close').click()
  await expect(win).toBeHidden()
})

/** Un fotograma del archivo exportado a `t` s, en RGB. */
const frameAt = (file: string, t: number): Buffer =>
  execFileSync(ffmpegPath as string, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 1 << 26 })
const meanDiff = (a: Buffer, b: Buffer): number => {
  let d = 0
  for (let i = 0; i < a.length; i++) d += Math.abs((a[i] as number) - (b[i] as number))
  return d / a.length
}
/** Pico (0..32768) del audio exportado entre `t` y `t + len` s. */
function audioPeak(file: string, t: number, len: number): number {
  const pcm = execFileSync(ffmpegPath as string, ['-v', 'error', '-ss', String(t), '-t', String(len), '-i', file, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'], { maxBuffer: 1 << 26 })
  let peak = 0
  for (let i = 0; i + 1 < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)))
  return peak
}

test('exportar: la imagen se congela, el audio calla durante la pausa y la duración cuadra', async () => {
  // Estado de la prueba anterior: el primer clip sin pausas. Se agrega una de 1 s a 1 s del inicio.
  const clips = page.getByTestId('row-V1').getByTestId('clip')
  await clips.first().click()
  await page.keyboard.press('Home')
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight')
  await page.getByTestId('holds-open').click()
  await page.getByTestId('holds-add').click()
  await expect(page.getByTestId('hold-row')).toHaveCount(1)
  await page.getByTestId('holds-close').click()
  await save()
  const total = Math.max(...saved().clips.map((c) => c.start + (c.out - c.in) + c.holds.reduce((a, h) => a + h.duration, 0)))

  await page.getByTestId('ws-export').click()
  await expect(page.getByTestId('export-form')).toBeVisible()
  await page.getByTestId('export-after').selectOption('nothing')
  await page.getByTestId('export-preset').selectOption('whatsapp-720')
  const out = await page.getByTestId('export-path').inputValue()
  await page.getByTestId('export-start').click()
  await expect(page.getByTestId('export-job-done')).toHaveCount(1, { timeout: 180_000 })

  const info = JSON.parse(execFileSync(ffprobe.path, ['-v', 'error', '-print_format', 'json', '-show_format', out], { encoding: 'utf8' })) as { format: { duration: string } }
  expect(Number(info.format.duration)).toBeGreaterThan(total - 0.15)
  expect(Number(info.format.duration)).toBeLessThan(total + 0.15)

  // Pausa de 1,0 a 2,0 s: imagen quieta dentro; antes y después cambia
  const still = meanDiff(frameAt(out, 1.2), frameAt(out, 1.8))
  const moving = meanDiff(frameAt(out, 0.4), frameAt(out, 0.9))
  const resumed = meanDiff(frameAt(out, 1.8), frameAt(out, 2.6))
  expect(still).toBeLessThan(moving / 3)
  expect(resumed).toBeGreaterThan(still * 3)
  // Audio: suena antes y después, calla durante la pausa
  expect(audioPeak(out, 0.2, 0.6)).toBeGreaterThan(2000)
  expect(audioPeak(out, 1.15, 0.7)).toBeLessThan(300)
  expect(audioPeak(out, 2.2, 0.6)).toBeGreaterThan(2000)
})

test('copiar y pegar propiedades: viajan como JSON y no llevan las pausas', async () => {
  await page.getByTestId('ws-edit').click()
  const clips = page.getByTestId('row-V1').getByTestId('clip')
  const before = saved().clips.sort((a, b) => a.start - b.start)

  // Opacidad 40 % en el primer clip (que tiene una pausa de la prueba anterior)
  await clips.first().click()
  await page.getByTestId('opacity').dblclick()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('40')
  await page.keyboard.press('Enter')

  await clips.first().click({ button: 'right', position: { x: 30, y: 20 } })
  await page.getByTestId('context-menu').getByText('Copiar propiedades').click()
  const json = await app.evaluate(({ clipboard }) => clipboard.readText())
  expect(JSON.parse(json).properties.transform.opacity).toBeCloseTo(0.4, 2)
  expect(json).not.toMatch(/holds/)

  await clips.nth(1).click({ button: 'right', position: { x: 30, y: 20 } })
  await page.getByTestId('context-menu').getByText('Pegar propiedades').click()
  await save()
  const after = saved().clips.sort((a, b) => a.start - b.start)
  expect(after[1]!.transform.opacity).toBeCloseTo(0.4, 2)
  expect(after[1]!.holds).toEqual(before[1]!.holds) // las pausas del destino no cambian
  expect(after[1]!.start).toBe(before[1]!.start)
})
