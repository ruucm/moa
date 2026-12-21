import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { login } from './review-session.mjs'

const wcag = page => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
const maps = page => page.locator('[data-pmap="root"]')
const trip = page => maps(page).nth(0)
const listings = page => maps(page).nth(1)
const explorer = page => page.locator('dialog[data-pmap="explorer"]')
const openMaps = async page => {
  await page.goto('/p/guide/maps')
  await expect(maps(page)).toHaveCount(2)
  // Leaflet loads on first use; the pins are drawn once it has (a marker is a zero-size anchor, the pin is inside).
  await expect(trip(page).locator('[data-pmap-pin]').first()).toBeVisible()
  await expect(listings(page).locator('[data-pmap-pin]').first()).toBeVisible()
}

// Points inside a box that something else is drawn over (rows 12px apart, five columns). A plain hit test looks
// through Leaflet's tiles and panes (pointer-events: none) and passes a panel the map covers, so pointer events are
// on everywhere while it measures.
const covered = (page, selector) => page.evaluate((selector) => {
  const box = document.querySelector(selector)
  const style = document.createElement('style')
  style.textContent = '*, *::before, *::after { pointer-events: auto !important; }'
  document.head.append(style)
  try {
    const r = box.getBoundingClientRect()
    const out = []
    for (let y = Math.max(r.top, 0) + 3; y < Math.min(r.bottom, innerHeight) - 2; y += 12) {
      for (let i = 1; i < 6; i++) {
        const x = r.left + (r.width * i) / 6
        const hit = document.elementFromPoint(x, y)
        if (!box.contains(hit)) out.push(`${Math.round(x)},${Math.round(y)} ${hit ? (typeof hit.className === 'string' && hit.className.split(' ')[0]) || hit.tagName : 'nothing'}`)
      }
    }
    return out.length > 6 ? [...out.slice(0, 6), `… ${out.length} points`] : out
  } finally {
    style.remove()
  }
}, selector)

test.beforeEach(async ({ page }) => { await login(page) })

test('지도는 표시 · 카드를 그리고 칩 · 찾기 · 정렬로 지도와 목록을 같이 바꾼다', async ({ page }) => {
  await openMaps(page)
  const map = trip(page)
  const cards = map.locator('[data-pmap="card"]')
  await expect(cards).toHaveCount(8)
  // The first sort (best rated) puts the 4.7 palace first.
  await expect(cards.first()).toContainText('Gyeongbokgung Palace')
  // A chip opens its panel; a pick applies at once to the list, the pins and the count.
  const chip = map.locator('[data-pmap-chip="group"]')
  await chip.click()
  const panel = page.locator('[data-pmap="filter-panel"]')
  await expect(panel).toBeVisible()
  expect(await covered(page, '[data-pmap="filter-panel"]')).toEqual([])
  await expect(chip).toHaveAttribute('aria-expanded', 'true')
  await panel.getByRole('button', { name: /^Markets/ }).click()
  await expect(cards).toHaveCount(2)
  await expect(map.locator('[data-pmap="count"]')).toContainText('Places 2')
  await expect(map.locator('[data-pmap="count"]')).toContainText('/ 8')
  await expect(chip).toHaveText('Markets')
  // Esc closes the panel and gives the focus back to its chip.
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(chip).toBeFocused()
  await map.locator('[data-pmap-chip="reset"]').click()
  await expect(cards).toHaveCount(8)
  // Every option says how many places it would leave; an option that would leave none is disabled.
  await map.locator('[data-pmap-chip="*"]').click()
  await expect(panel.getByRole('button', { name: /^Free\s*5$/ })).toBeVisible()
  await panel.getByRole('button', { name: /^Free/ }).click()
  await expect(panel.locator('[data-pmap="filter-done"]')).toHaveText('Show 5 places')
  await panel.locator('[data-pmap="filter-done"]').click()
  await expect(cards).toHaveCount(5)
  await map.locator('[data-pmap-chip="reset"]').click()
  // Search and sort.
  await map.locator('[data-pmap="search"]').fill('bukchon')
  await expect(cards).toHaveCount(1)
  await map.locator('[data-pmap="search"]').fill('')
  await map.locator('[data-pmap="sort"]').selectOption({ label: 'Name' })
  await expect(cards.first()).toContainText('Bukchon Hanok Village')
  // The page keeps the choice in the tab: a reload shows the same sort.
  await page.reload()
  await expect(trip(page).locator('[data-pmap="sort"]')).toHaveValue(/title/)
})

test('크게 보기는 사진을 넘기고 Esc 로 사진 · 크게 보기를 차례로 닫고 초점을 돌려준다', async ({ page }) => {
  await openMaps(page)
  const card = trip(page).locator('[data-pmap="card"]').first()
  await card.click()
  const dialog = explorer(page)
  await expect(dialog).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'A day in Seoul, full screen' })).toBeVisible()
  await expect(dialog.locator('[data-pmap="title"]')).toHaveText('Gyeongbokgung Palace')
  await expect(dialog.locator('[data-pmap="counter"]')).toHaveText('1 / 2')
  await dialog.locator('[data-pmap="next"]').click()
  await expect(dialog.locator('[data-pmap="counter"]')).toHaveText('2 / 2')
  await page.keyboard.press('ArrowRight')
  await expect(dialog.locator('[data-pmap="counter"]')).toHaveText('1 / 2')
  // The map beside the panel shows the place it is about.
  await expect(dialog.locator('[data-pmap-pin][data-pmap-on]')).toContainText('Gyeongbokgung')
  await dialog.locator('[data-pmap="photo"]').click()
  await expect(dialog.locator('[data-pmap="zoom"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog.locator('[data-pmap="zoom"]')).toBeHidden()
  await expect(dialog).toBeVisible()
  // The full-screen filter chips work there too, and Esc closes their panel first.
  await dialog.locator('[data-pmap="back"]').click()
  await dialog.locator('[data-pmap-chip="district"]').click()
  await expect(dialog.locator('[data-pmap="filter-panel"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog.locator('[data-pmap="filter-panel"]')).toBeHidden()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(card).toBeFocused()
  await expect(page.evaluate(() => getComputedStyle(document.documentElement).overflow)).resolves.not.toBe('hidden')
})

test('크게 보기의 필터 판과 화면 가득 사진은 옆 지도의 그림 · 표시 · 알약보다 위에 그려진다', async ({ page }) => {
  await openMaps(page)
  await trip(page).locator('[data-pmap="expand"]').click()
  const dialog = explorer(page)
  await expect(dialog.locator('[data-pmap-pin]').first()).toBeVisible()
  const map = await dialog.locator('[data-pmap="map"]').boundingBox()
  const panel = dialog.locator('[data-pmap="filter-panel"]')
  for (const chip of ['*', 'district']) {
    await dialog.locator(`[data-pmap-chip="${chip}"]`).click()
    await expect(panel).toBeVisible()
    // The chip's panel opens over the map, which sits on the left …
    const box = await panel.boundingBox()
    expect(box.x).toBeLessThan(map.x + map.width - 100)
    expect(box.y + box.height).toBeGreaterThan(map.y + 40)
    // … and nothing of the map is drawn over it.
    expect(await covered(page, '[data-pmap="filter-panel"]')).toEqual([])
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  }
  await dialog.locator('[data-pmap="card"]').first().click()
  await dialog.locator('[data-pmap="photo"]').click()
  await expect(dialog.locator('[data-pmap="zoom"]')).toBeVisible()
  expect(await covered(page, '[data-pmap="zoom"]')).toEqual([])
})

test('표시는 키보드로 열리고, 페이지 안 제목으로 가는 단추는 크게 보기를 닫고 그 제목으로 내려간다', async ({ page }) => {
  await openMaps(page)
  // N Seoul Tower stands apart from the other places, so it is a pin of its own, not inside a bubble.
  const pin = trip(page).locator('.leaflet-marker-icon').filter({ has: page.locator('[data-pmap-pin]', { hasText: 'N Seoul Tower' }) })
  await pin.focus()
  await page.keyboard.press('Enter')
  await expect(explorer(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(explorer(page)).toBeHidden()
  await page.evaluate(() => window.scrollTo(0, 0))
  await trip(page).locator('[data-pmap="card"]').first().click()
  await explorer(page).locator('[data-pmap="jump"]').click()
  await expect(explorer(page)).toBeHidden()
  await expect.poll(() => page.evaluate(() => Math.round([...document.querySelectorAll('main h2')].find(h => h.textContent.trim() === 'Data').getBoundingClientRect().top))).toBeLessThan(200)
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(400)
})

test('날짜가 지난 곳은 회색으로 맨 뒤에 놓이고 날짜 칩은 오늘부터 센다', async ({ page }) => {
  await openMaps(page)
  const map = listings(page)
  const cards = map.locator('[data-pmap="card"]')
  await expect(cards).toHaveCount(5)
  await expect(cards.last()).toContainText('Passed')
  await expect(map.getByText('Viewing day passed')).toBeVisible()
  await map.locator('[data-pmap-chip="viewing"]').click()
  await page.locator('[data-pmap="filter-panel"]').getByRole('button', { name: /^Passed/ }).click()
  await expect(cards.first()).toContainText('Example flat E')
  await page.keyboard.press('Escape')
  await map.locator('[data-pmap-chip="reset"]').click()
  // A price tag shows the tab, the price and the badge; the place being looked at is never inside a bubble.
  await cards.filter({ hasText: 'Example flat A' }).click()
  const tag = explorer(page).locator('[data-pmap-pin][data-pmap-on]')
  await expect(tag).toContainText('₩420M')
  await expect(tag).toContainText('59㎡')
  await expect(tag).toContainText('18%↓')
})

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test(`지도 안내 문서는 가로로 넘치지 않고 접근성 검사를 통과한다 (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await openMaps(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
    if (viewport.width < 640) {
      // On a phone a chip's panel is a sheet from the bottom of the screen.
      await trip(page).locator('[data-pmap-chip="fee"]').click()
      const box = await page.locator('[data-pmap="filter-panel"]').boundingBox()
      expect(Math.abs(box.y + box.height - viewport.height)).toBeLessThanOrEqual(2)
      expect(Math.abs(box.width - viewport.width)).toBeLessThanOrEqual(1)
      expect(await covered(page, '[data-pmap="filter-panel"]')).toEqual([])
      await page.keyboard.press('Escape')
    }
    const results = await wcag(page)
    expect(results.violations.map(({ id, nodes }) => `${id}: ${nodes.length}`)).toEqual([])
  })
}

test('크게 보기도 접근성 검사를 통과하고 폰에서는 지도 아래에 판을 둔다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openMaps(page)
  await trip(page).locator('[data-pmap="card"]').first().click()
  const dialog = explorer(page)
  await expect(dialog.locator('[data-pmap="title"]')).toBeVisible()
  const [map, panel] = await Promise.all([dialog.locator('[data-pmap="map"]').boundingBox(), dialog.locator('[data-pmap="panel"]').boundingBox()])
  expect(panel.y).toBeGreaterThanOrEqual(map.y + map.height - 2)
  // Every filter in one sheet: it rises over the map and stays above it.
  await dialog.locator('[data-pmap-chip="*"]').click()
  const sheet = dialog.locator('[data-pmap="filter-panel"]')
  await expect(sheet).toBeVisible()
  expect((await sheet.boundingBox()).y).toBeLessThan(map.y + map.height - 20)
  expect(await covered(page, '[data-pmap="filter-panel"]')).toEqual([])
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(dialog).toBeVisible()
  const results = await wcag(page)
  expect(results.violations.map(({ id, nodes }) => `${id}: ${nodes.length}`)).toEqual([])
})
