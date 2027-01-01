import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { login } from './review-session.mjs'
import { reviewPassword } from '../scripts/review-fixtures.mjs'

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

test('지도 그림은 사이트가 Referer 를 막아도(Referrer-Policy: no-referrer) 사이트 출처만 Referer 로 달아 받아 온다', async ({ page }) => {
  // The HTTPS deployment answers every page with "Referrer-Policy: no-referrer", so a page's address (a shared link's
  // token) never leaves the site. OpenStreetMap's tile server turns away a request that carries no Referer — it sends
  // its "Access blocked" picture in place of the map — so a tile asks with the site's origin, and only the origin.
  await page.route('**/p/guide/maps', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'referrer-policy': 'no-referrer' } })
  })
  const referers = []
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  await page.route('https://tile.openstreetmap.org/**', (route) => {
    referers.push(route.request().headers().referer || '(none)')
    return route.fulfill({ status: 200, contentType: 'image/png', body: pixel })
  })
  await openMaps(page)
  await expect.poll(() => referers.length).toBeGreaterThan(0)
  expect([...new Set(referers)]).toEqual([new URL(page.url()).origin + '/'])
  await expect(trip(page).locator('img.leaflet-tile').first()).toHaveAttribute('referrerpolicy', 'strict-origin')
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

test('♡ 는 장소를 찜하고, 찜 칩은 찜한 곳만 지도와 목록에 모으며, 찜은 계정에 남아 다른 기기에서도 보인다', async ({ page, browser }) => {
  await openMaps(page)
  const map = trip(page)
  const cards = map.locator('[data-pmap="card"]')
  const chip = map.locator('[data-pmap-chip="saved"]')
  await expect(chip).toHaveAttribute('aria-pressed', 'false')
  await expect(chip.locator('b')).toHaveCount(0)
  // A heart on a card saves the place: it fills, the chip counts it, and its pin carries a heart.
  const palace = map.getByRole('button', { name: 'Save Gyeongbokgung Palace' })
  const kept = page.waitForResponse(r => r.url().includes('/api/favorites') && r.request().method() === 'POST')
  await palace.click()
  expect((await kept).ok()).toBeTruthy()
  await expect(palace).toHaveAttribute('aria-pressed', 'true')
  await expect(chip.locator('b')).toHaveText('1')
  await expect(map.locator('[data-pmap-saved="true"]')).not.toHaveCount(0)
  const market = map.getByRole('button', { name: 'Save Gwangjang Market' })
  await market.click()
  await expect(chip.locator('b')).toHaveText('2')
  // The heart widens the pin: its text stays inside it (a pin is as wide as its content).
  const marketPin = map.locator('[data-pmap-pin][data-pmap-saved]', { hasText: 'Gwangjang' })
  await expect(marketPin).toBeVisible()
  expect(await marketPin.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  // The chip keeps only the saved places, on the map and in the list.
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await expect(cards).toHaveCount(2)
  await expect(map.locator('[data-pmap="count"]')).toContainText('Places 2')
  await expect(map.locator('[data-pmap-pin]:not([data-pmap-saved])')).toHaveCount(0)
  // The other map on the page keeps a list of its own.
  await expect(listings(page).locator('[data-pmap-chip="saved"] b')).toHaveCount(0)
  // The list is the account's: a browser that never saw this page (another device) shows the same two.
  const other = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  try {
    const second = await other.newPage()
    await login(second)
    await second.goto('/p/guide/maps')
    await expect(trip(second).locator('[data-pmap-chip="saved"] b')).toHaveText('2')
    await expect(trip(second).getByRole('button', { name: 'Save Gwangjang Market' })).toHaveAttribute('aria-pressed', 'true')
  } finally { await other.close() }
  // A reload keeps the saved view (this tab remembers the chip).
  await page.reload()
  await expect(trip(page).locator('[data-pmap="card"]')).toHaveCount(2)
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  // The full-screen view takes the heart off the place on screen and keeps it open until the reader goes back.
  await cards.filter({ hasText: 'Gyeongbokgung Palace' }).click()
  const dialog = explorer(page)
  const save = dialog.locator('[data-pmap="save-detail"]')
  await expect(save).toHaveAttribute('aria-pressed', 'true')
  await save.click()
  await expect(save).toHaveAttribute('aria-pressed', 'false')
  await expect(dialog.locator('[data-pmap="title"]')).toHaveText('Gyeongbokgung Palace')
  await dialog.locator('[data-pmap="back"]').click()
  await expect(dialog.locator('[data-pmap="card"]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(cards).toHaveCount(1)
  // Nothing saved left: the list says how to save, and Reset shows every place again.
  await market.click()
  await expect(map.locator('[data-pmap="empty"]')).toContainText('Nothing saved yet')
  await map.locator('[data-pmap-chip="reset"]').click()
  await expect(chip).toHaveAttribute('aria-pressed', 'false')
  await expect(cards).toHaveCount(8)
})

test('계정이 없으면(공유 링크 손님) 찜은 이 브라우저에 남는다', async ({ page }) => {
  await page.route('**/api/favorites**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"Login required."}' }))
  await openMaps(page)
  const map = trip(page)
  const chip = map.locator('[data-pmap-chip="saved"]')
  await map.getByRole('button', { name: 'Save Bukchon Hanok Village' }).click()
  await expect(chip.locator('b')).toHaveText('1')
  await expect(chip).toHaveAttribute('title', /this browser only/)
  await page.reload()
  await expect(map.getByRole('button', { name: 'Save Bukchon Hanok Village' })).toHaveAttribute('aria-pressed', 'true')
  await expect(chip.locator('b')).toHaveText('1')
})

test('찜 API 는 계정마다 따로 두고, 초대받지 않은 프로젝트와 잘못된 요청을 거절한다', async ({ page, playwright }) => {
  const api = page.request
  const body = { slug: 'guide', doc: 'maps', list: 'guide-trip' }
  // The admin's list and the member's list are apart.
  expect((await (await api.post('/api/favorites', { data: { ...body, id: 'bukchon', on: true } })).json()).ids).toEqual(['bukchon'])
  expect((await (await api.post('/api/favorites', { data: { ...body, id: 'insadong', on: true } })).json()).ids).toEqual(['insadong', 'bukchon'])
  expect((await (await api.get('/api/favorites?slug=guide&doc=maps')).json()).lists).toEqual({ 'guide-trip': ['insadong', 'bukchon'] })
  // Bad requests and a document that is not there.
  expect((await api.post('/api/favorites', { data: { ...body, id: 'bukchon' } })).status()).toBe(400)
  expect((await api.post('/api/favorites', { data: { ...body, ids: [7] } })).status()).toBe(400)
  expect((await api.post('/api/favorites', { data: { ...body, doc: 'no-such-doc', id: 'x', on: true } })).status()).toBe(404)
  // A member sees only their invited projects (guide is not one of them).
  const member = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL })
  expect((await member.post('/api/login', { data: { email: 'member@moa.example', password: reviewPassword } })).ok()).toBeTruthy()
  expect((await member.get('/api/favorites?slug=guide&doc=maps')).status()).toBe(403)
  await member.dispose()
  // No account: the gate answers 401.
  const guest = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL })
  expect((await guest.get('/api/favorites?slug=guide&doc=maps')).status()).toBe(401)
  await guest.dispose()
  // Setting the whole list (a browser's own hearts joining the account's), then clearing it.
  expect((await (await api.post('/api/favorites', { data: { ...body, ids: ['namsan', 'insadong'] } })).json()).ids).toEqual(['namsan', 'insadong'])
  expect((await (await api.post('/api/favorites', { data: { ...body, ids: [] } })).json()).ids).toEqual([])
  expect((await (await api.get('/api/favorites?slug=guide&doc=maps')).json()).lists).toEqual({})
})
