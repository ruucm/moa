import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { login } from './review-session.mjs'

// A phone: touch, no hover, 390 × 844.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

const presenter = page => page.getByRole('dialog', { name: /^Presentation/ })
const onScreen = page => presenter(page).locator('[data-current-slide]')
const controls = page => presenter(page).getByRole('toolbar', { name: 'Presentation controls' })
const opacity = locator => locator.evaluate(node => getComputedStyle(node).opacity)
const wcag = page => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
const openDeck = async page => {
  await page.goto('/p/guide/slides')
  await expect(page.getByRole('group', { name: /^1 of 8/ })).toBeVisible()
  await page.evaluate(() => localStorage.removeItem('hub.deck.turn'))
}
// Playwright has no swipe: a touch start, a few moves and an end, as a finger sends them.
async function swipe(page, from, to) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] })
  for (let step = 1; step <= 6; step++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * step / 6, y: from.y + (to.y - from.y) * step / 6 }] })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}
const showControls = async page => {
  if (await opacity(controls(page)) !== '1') {
    const { width, height } = page.viewportSize()
    await page.touchscreen.tap(width / 2, height / 2)
  }
  await expect.poll(() => opacity(controls(page))).toBe('1')
}

test.beforeEach(async ({ page }) => { await login(page) })

test('폰 문서에서 장을 톡 치면 그 장부터 화면 가득 열리고, 세로로 든 폰에서는 장을 눕혀 화면을 채운다', async ({ page }) => {
  await openDeck(page)
  expect(await page.evaluate(() => matchMedia('(hover: none) and (pointer: coarse)').matches)).toBe(true)
  const card = page.getByRole('group', { name: /^2 of 8/ })
  await card.scrollIntoViewIfNeeded()
  const frame = await card.locator('[data-slide-frame]').boundingBox()
  await page.touchscreen.tap(frame.x + frame.width * 0.85, frame.y + frame.height * 0.5)
  await expect(presenter(page)).toBeVisible()
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^2 of 8/)
  await expect(presenter(page).locator('[data-sideways]')).toHaveCount(1)
  // The slide lies sideways: its height takes the screen's whole width and its width runs down the
  // screen, so it is 16/9 times as large as an upright slide.
  const { width, height } = page.viewportSize()
  const slide = await onScreen(page).boundingBox()
  expect(Math.abs(slide.width - width)).toBeLessThanOrEqual(1)
  expect(Math.abs(slide.height - width * 16 / 9)).toBeLessThanOrEqual(2)
  expect(slide.height).toBeLessThanOrEqual(height)
  // The slide's right side is at the bottom of the screen: a tap there turns the page, one at the top goes back.
  await page.touchscreen.tap(width / 2, height * 0.9)
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^3 of 8/)
  await page.touchscreen.tap(width / 2, height * 0.1)
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^2 of 8/)
  // A swipe up the screen is a swipe to the left on the sideways slide: the next page.
  await swipe(page, { x: width / 2, y: height * 0.7 }, { x: width / 2, y: height * 0.3 })
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^3 of 8/)
  await swipe(page, { x: width / 2, y: height * 0.3 }, { x: width / 2, y: height * 0.7 })
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^2 of 8/)
  await showControls(page)
  expect((await wcag(page)).violations.map(({ id, nodes }) => `${id}: ${nodes.length}`)).toEqual([])
  // A tap on a link or a button in the document's slides keeps its own meaning.
  await showControls(page)
  await presenter(page).getByRole('button', { name: 'End presentation (Esc)' }).tap()
  await expect(presenter(page)).toBeHidden()
  await page.getByRole('group', { name: /^5 of 8/ }).getByRole('button', { name: 'Start timer' }).tap()
  await expect(presenter(page)).toBeHidden()
})

test('조작 단추가 숨으면 가운데 탭으로 다시 나오고, 돌리기 단추로 장을 세우면 다음에도 세워서 연다', async ({ page }) => {
  await openDeck(page)
  await page.getByRole('button', { name: 'Present', exact: true }).tap()
  await expect(presenter(page)).toBeVisible()
  // The controls fade after a while; a tap in the middle brings them back and does not turn the page.
  await expect.poll(() => opacity(controls(page)), { timeout: 9000 }).toBe('0')
  const { width, height } = page.viewportSize()
  await page.touchscreen.tap(width / 2, height / 2)
  await expect.poll(() => opacity(controls(page))).toBe('1')
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^1 of 8/)
  // A phone has no keyboard to explain.
  await expect(presenter(page).getByRole('button', { name: 'Keyboard shortcuts (?)' })).toBeHidden()
  const turn = presenter(page).getByRole('button', { name: 'Turn the slide sideways' })
  await expect(turn).toHaveAttribute('aria-pressed', 'true')
  await turn.tap()
  await expect(turn).toHaveAttribute('aria-pressed', 'false')
  await expect(presenter(page).locator('[data-sideways]')).toHaveCount(0)
  const slide = await onScreen(page).boundingBox()
  expect(Math.abs(slide.width - width)).toBeLessThanOrEqual(1)
  const bar = await controls(page).boundingBox()
  expect(bar.x).toBeGreaterThanOrEqual(0)
  expect(bar.x + bar.width).toBeLessThanOrEqual(width)
  // Standing up, the sides of the screen turn the pages, and so does a swipe to the left.
  const middle = slide.y + slide.height / 2
  await page.touchscreen.tap(width * 0.9, middle)
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^2 of 8/)
  await swipe(page, { x: width * 0.8, y: middle }, { x: width * 0.2, y: middle })
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^3 of 8/)
  await page.touchscreen.tap(width * 0.1, middle)
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^2 of 8/)
  await showControls(page)
  await presenter(page).getByRole('button', { name: 'End presentation (Esc)' }).tap()
  await expect(presenter(page)).toBeHidden()
  // The choice is kept in the browser.
  await page.getByRole('button', { name: 'Present', exact: true }).tap()
  await expect(presenter(page).getByRole('button', { name: 'Turn the slide sideways' })).toHaveAttribute('aria-pressed', 'false')
  await expect(presenter(page).locator('[data-sideways]')).toHaveCount(0)
  await page.evaluate(() => localStorage.removeItem('hub.deck.turn'))
})

test('가로로 든 폰은 장을 세운 채 화면 높이를 채우고 돌리기 단추를 두지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await openDeck(page)
  await page.getByRole('button', { name: 'Present', exact: true }).tap()
  await expect(presenter(page)).toBeVisible()
  await expect(presenter(page).locator('[data-sideways]')).toHaveCount(0)
  const slide = await onScreen(page).boundingBox()
  expect(Math.abs(slide.height - 390)).toBeLessThanOrEqual(1)
  await expect(presenter(page).getByRole('button', { name: 'Turn the slide sideways' })).toHaveCount(0)
  await page.touchscreen.tap(844 * 0.9, 195)
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^2 of 8/)
  // All slides: two columns or more on a phone, and a tap picks one.
  await showControls(page)
  await presenter(page).getByRole('button', { name: 'All slides (O)' }).tap()
  const overview = presenter(page).getByRole('region', { name: 'All slides' })
  await expect(overview).toBeVisible()
  await overview.getByRole('button', { name: /^6/ }).tap()
  await expect(onScreen(page)).toHaveAttribute('aria-label', /^6 of 8/)
})
