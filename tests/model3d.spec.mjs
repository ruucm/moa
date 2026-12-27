import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import fs from 'node:fs'
import path from 'node:path'
import { login } from './review-session.mjs'
import { reviewRoot } from '../scripts/review-fixtures.mjs'

const wcag = page => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
const models = page => page.locator('[data-m3d="root"]')
const first = page => models(page).nth(0)
const canvas = model => model.locator('[data-m3d="canvas"]')
const drawn = model => model.locator('[data-m3d="canvas"][data-ready]')
const markers = model => model.locator('[data-m3d="marker"]')
// Where a label's number sits over the canvas: the viewer writes it as a transform on every frame that moves.
const spot = marker => marker.evaluate(el => el.style.transform)
const openModels = async page => {
  await page.goto('/p/guide/models')
  await expect(models(page)).toHaveCount(2)
  // three.js and the model load when the viewer comes near the screen; the canvas is marked once a frame is drawn.
  await expect(drawn(first(page))).toBeVisible({ timeout: 30000 })
  await expect(markers(first(page))).toHaveCount(4)
}
// How far the page itself has scrolled, whichever element does the scrolling.
const scrolled = page => page.evaluate(() => {
  let top = document.scrollingElement.scrollTop
  for (const el of document.querySelectorAll('*')) if (el.scrollTop > top) top = el.scrollTop
  return top
})

test.beforeEach(async ({ page }) => { await login(page) })

test('모델을 그리고 보기 · 부품 · 설명 점으로 화면을 바꾼다', async ({ page }) => {
  await openModels(page)
  const model = first(page)
  const views = model.locator('[data-m3d="view"]')
  const parts = model.locator('[data-m3d="part"]')
  const rows = model.locator('[data-m3d="label"]')
  await expect(views).toHaveText(['Whole', 'Nozzle', 'From above'])
  await expect(parts).toHaveText(['Heat sink', 'Heater block', 'Filament'])
  await expect(rows).toHaveCount(4)
  await expect(canvas(model)).toHaveAttribute('role', 'img')
  await expect(canvas(model)).toHaveAccessibleName('Hot end of a 3D printer: 3D view')

  // A view flies the camera: the numbers move, and the button stays pressed.
  await expect(views.nth(0)).toHaveAttribute('aria-pressed', 'true')
  const whole = await spot(markers(model).nth(3))
  await views.nth(1).click()
  await expect(views.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(views.nth(0)).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => spot(markers(model).nth(3))).not.toBe(whole)
  await views.nth(0).click()
  await expect.poll(() => spot(markers(model).nth(3))).toBe(whole)

  // A part hides its nodes, and the label that sits on them goes with it.
  await expect(markers(model).nth(1)).toBeVisible()
  await parts.nth(0).click()
  await expect(parts.nth(0)).toHaveAttribute('aria-pressed', 'false')
  await expect(parts.nth(0)).toHaveAccessibleName('Show Heat sink')
  await expect(markers(model).nth(1)).toBeHidden()
  await expect(markers(model).nth(3)).toBeVisible()
  await parts.nth(0).click()
  await expect(parts.nth(0)).toHaveAccessibleName('Hide Heat sink')
  await expect(markers(model).nth(1)).toBeVisible()

  // A label is picked in the list or on the model; its text shows at the point.
  await rows.nth(3).click()
  await expect(rows.nth(3)).toHaveAttribute('aria-pressed', 'true')
  await expect(markers(model).nth(3)).toContainText('0.4 mm opening')
  await markers(model).nth(2).click()
  await expect(rows.nth(2)).toHaveAttribute('aria-pressed', 'true')
  await expect(rows.nth(3)).toHaveAttribute('aria-pressed', 'false')
  await expect(markers(model).nth(2)).toContainText('melts the filament')

  // The pin button takes the numbers off the model; the list stays.
  const marks = model.locator('[data-m3d="marks"]')
  await marks.click()
  await expect(marks).toHaveAttribute('aria-pressed', 'false')
  await expect(markers(model)).toHaveCount(0)
  await expect(rows).toHaveCount(4)
  await marks.click()
  await expect(markers(model)).toHaveCount(4)
})

test('끌면 돌고 키로도 돌리며 처음 보기로 돌아온다', async ({ page }) => {
  await openModels(page)
  const model = first(page)
  const nozzle = markers(model).nth(3)
  const heater = markers(model).nth(2)
  const home = await spot(heater)
  const box = await canvas(model).boundingBox()

  // A drag that starts on the bare canvas turns the model.
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.25)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.3, { steps: 6 })
  await page.mouse.up()
  const dragged = await spot(heater)
  expect(dragged).not.toBe(home)
  await expect(canvas(model)).toBeFocused()

  // A drag that starts on a number turns it too, and does not pick the label.
  const at = await nozzle.boundingBox()
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width / 2 + 90, at.y + at.height / 2 + 10, { steps: 6 })
  await page.mouse.up()
  expect(await spot(heater)).not.toBe(dragged)
  await expect(model.locator('[data-m3d="label"][aria-pressed="true"]')).toHaveCount(0)

  // Keys: arrows turn, + zooms, 0 returns to the first view.
  await canvas(model).focus()
  const beforeKey = await spot(heater)
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => spot(heater)).not.toBe(beforeKey)
  await page.keyboard.press('+')
  await page.keyboard.press('0')
  await expect.poll(() => spot(heater)).toBe(home)

  // The Reset button does the same after a turn.
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => spot(heater)).not.toBe(home)
  await model.locator('[data-m3d="reset"]').click()
  await expect.poll(() => spot(heater)).toBe(home)
})

test('휠은 모델을 누르기 전에는 페이지를 넘기고 누른 뒤에는 확대한다', async ({ page }) => {
  await openModels(page)
  const model = first(page)
  const box = await canvas(model).boundingBox()
  const a = markers(model).nth(0)
  const d = markers(model).nth(3)
  const gap = async () => {
    const [p, q] = await Promise.all([a.boundingBox(), d.boundingBox()])
    return Math.hypot(p.x - q.x, p.y - q.y)
  }

  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.25)
  const top = await scrolled(page)
  const wide = await gap()
  await page.mouse.wheel(0, 240)
  await expect.poll(() => scrolled(page)).toBeGreaterThan(top)
  await expect(model.getByRole('status')).toContainText('Click the model')

  await canvas(model).scrollIntoViewIfNeeded()
  const again = await canvas(model).boundingBox()
  await page.mouse.click(again.x + again.width * 0.2, again.y + again.height * 0.25)
  const held = await scrolled(page)
  await page.mouse.wheel(0, -240)
  await expect.poll(gap).toBeGreaterThan(wide)
  expect(await scrolled(page)).toBe(held)
})

test('크게 보기는 같은 캔버스를 옮기고 닫으면 보던 자리와 초점이 돌아온다', async ({ page }) => {
  await openModels(page)
  const model = first(page)
  const dialog = page.locator('dialog[data-m3d="dialog"]')
  await model.locator('[data-m3d="view"]').nth(1).click()
  await expect(model.locator('[data-m3d="view"]').nth(1)).toHaveAttribute('aria-pressed', 'true')

  await model.locator('[data-m3d="expand"]').click()
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAccessibleName('Hot end of a 3D printer, full screen')
  // One canvas: it moved out of the page into the dialog, with the model and the view it had.
  await expect(canvas(model)).toHaveCount(0)
  await expect(dialog.locator('[data-m3d="canvas"][data-ready]')).toHaveCount(1)
  await expect(dialog.locator('[data-m3d="view"]').nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.locator('[data-m3d="marker"]')).toHaveCount(4)
  await dialog.locator('[data-m3d="part"]').nth(1).click()
  await expect(dialog.locator('[data-m3d="part"]').nth(1)).toHaveAttribute('aria-pressed', 'false')
  expect((await wcag(page)).violations).toEqual([])

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(canvas(model)).toHaveCount(1)
  await expect(drawn(model)).toBeVisible()
  await expect(model.locator('[data-m3d="expand"]')).toBeFocused()
  // What was changed in full screen is still so in the page.
  await expect(model.locator('[data-m3d="part"]').nth(1)).toHaveAttribute('aria-pressed', 'false')
  await expect(model.locator('[data-m3d="view"]').nth(1)).toHaveAttribute('aria-pressed', 'true')

  await model.locator('[data-m3d="expand"]').click()
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-m3d="close"]').click()
  await expect(dialog).toBeHidden()
})

test('없는 파일은 그 자리에 까닭을 적고 다른 모델은 그대로 그린다', async ({ page }) => {
  const file = path.join(reviewRoot, 'projects', 'guide', 'model-missing.mdx')
  fs.writeFileSync(file, "export const title = '없는 3D 파일 검수'\nexport const order = 97\n\n# 없는 파일\n\n<Model3D src=\"/guide/none.glb\" title=\"Missing\" />\n\n<Model3D title=\"No file\" locale=\"ko\" />\n")
  try {
    await page.goto('/p/guide/model-missing')
    await expect(models(page)).toHaveCount(2)
    const errors = page.locator('[data-m3d="error"]')
    await expect(errors).toHaveCount(2, { timeout: 30000 })
    await expect(errors.nth(0)).toContainText('The 3D model could not load')
    await expect(errors.nth(1)).toContainText('3D 모델을 불러오지 못했습니다')
    await expect(errors.nth(0)).toHaveAttribute('role', 'alert')
    await expect(page.locator('[data-m3d="canvas"][data-ready]')).toHaveCount(0)
    await expect(page.locator('[data-m3d="expand"]')).toHaveCount(0)
  } finally {
    fs.rmSync(file, { force: true })
  }
})

test('데스크톱과 휴대폰에서 접근성 위반이 없고 옆으로 넘치지 않는다', async ({ page }) => {
  await openModels(page)
  await models(page).nth(1).scrollIntoViewIfNeeded()
  await expect(drawn(models(page).nth(1))).toBeVisible({ timeout: 30000 })
  expect((await wcag(page)).violations).toEqual([])

  await page.setViewportSize({ width: 390, height: 844 })
  await openModels(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  const model = first(page)
  const box = await canvas(model).boundingBox()
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  expect((await wcag(page)).violations).toEqual([])
  // Full screen fills a phone and keeps its buttons inside it.
  await model.locator('[data-m3d="expand"]').click()
  const dialog = page.locator('dialog[data-m3d="dialog"]')
  await expect(dialog).toBeVisible()
  const close = await dialog.locator('[data-m3d="close"]').boundingBox()
  expect(close.x + close.width).toBeLessThanOrEqual(390)
  expect(close.y).toBeGreaterThanOrEqual(0)
  expect((await wcag(page)).violations).toEqual([])
})
