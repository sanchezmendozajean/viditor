import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import ffmpegPath from 'ffmpeg-static'

const root = resolve(import.meta.dirname, '../..')
let work: string
let app: ElectronApplication
let page: Page

test.beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), 'viditor-e2e-clip-'))
  const env = { ...process.env } as Record<string, string>
  delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({ args: [root, `--user-data-dir=${join(work, 'u')}`], env })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  const parent = join(work, 'projects')
  mkdirSync(parent)
  await page.getByTestId('new-project').click()
  await page.getByTestId('np-name').fill('Capturas')
  await page.getByTestId('np-dir').fill(parent)
  await page.getByTestId('np-create').click()
  await expect(page.getByTestId('timeline')).toBeVisible()
})

test.afterAll(async () => {
  await app.close()
  rmSync(work, { recursive: true, force: true })
})

test('«Imagen desde el portapapeles» guarda la captura como PNG del proyecto y la agrega a los recursos', async () => {
  // Sin imagen en el portapapeles: avisa y no agrega nada
  await app.evaluate(({ clipboard }) => clipboard.clear())
  await page.getByTestId('add-generated-btn').click()
  await page.getByTestId('context-menu').getByText('Imagen desde el portapapeles').click()
  await expect(page.getByTestId('toast')).toContainText('no contiene una imagen')
  await expect(page.getByTestId('media-item')).toHaveCount(0)

  // Con una imagen (320×180 roja) en el portapapeles
  const png = join(work, 'captura.png')
  execFileSync(ffmpegPath as string, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=320x180', '-frames:v', '1', png], { stdio: 'pipe' })
  const b64 = readFileSync(png).toString('base64')
  await app.evaluate(async ({ clipboard, ClipboardItem }, data) => {
    const blob = new Blob([Buffer.from(data, 'base64')], { type: 'image/png' })
    await clipboard.write([new ClipboardItem({ 'image/png': blob })])
  }, b64)
  await page.getByTestId('add-generated-btn').click()
  await page.getByTestId('context-menu').getByText('Imagen desde el portapapeles').click()
  await expect(page.getByTestId('media-item')).toHaveCount(1)
  const dir = join(work, 'projects', 'Capturas', 'media')
  expect(existsSync(dir)).toBe(true)
  const files = readdirSync(dir)
  expect(files).toHaveLength(1)
  expect(files[0]).toMatch(/^Captura \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.png$/)

  // Una segunda captura en el mismo segundo no pisa la primera
  await page.getByTestId('add-generated-btn').click()
  await page.getByTestId('context-menu').getByText('Imagen desde el portapapeles').click()
  await expect(page.getByTestId('media-item')).toHaveCount(2)
  expect(readdirSync(dir)).toHaveLength(2)
})
