import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { login } from './review-session.mjs'

const wcag = page => new AxeBuilder({ page }).include('[data-cal="root"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
const calendars = page => page.locator('[data-cal="root"]')
const shop = page => calendars(page).nth(0)
const all = page => calendars(page).nth(1)
const open = async page => {
  await page.goto('/p/guide/calendar')
  await expect(calendars(page)).toHaveCount(2)
}
const shown = cal => cal.locator('[data-cal="month"]:not([hidden])')
const row = (cal, title) => shown(cal).locator('[data-cal-item]').filter({ hasText: title })
// The days a bar covers, read off the page: the columns its box spans in its week.
const coveredBy = (cal, title) => shown(cal).first().evaluate((month, title) => {
  const days = []
  for (const tr of month.querySelectorAll('tbody tr')) {
    for (const bar of tr.querySelectorAll('[data-cal="event"]')) {
      if (bar.title !== title) continue
      const b = bar.getBoundingClientRect()
      for (const td of tr.querySelectorAll('td[data-cal-day]')) {
        const r = td.getBoundingClientRect()
        const middle = r.left + r.width / 2
        if (middle > b.left && middle < b.right) days.push(td.dataset.calDay)
      }
    }
  }
  return days
}, title)
const dates = (from, to) => { const out = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) out.push(new Date(t).toISOString().slice(0, 10)); return out }

test.beforeEach(async ({ page }) => { await login(page) })

test('막대는 제 날짜를 정확히 덮고, 날짜는 맞는 요일 칸에 놓인다', async ({ page }) => {
  await open(page)
  const cal = shop(page)
  await expect(cal.locator('[data-cal="now"]')).toHaveText('January 2027')
  await expect(cal.locator('td[aria-current="date"]')).toHaveAttribute('data-cal-day', '2027-01-12')
  const columns = await shown(cal).evaluate(month => [...month.querySelectorAll('td[data-cal-day]')].map(td => [td.dataset.calDay, td.cellIndex]))
  expect(columns).toHaveLength(31)
  for (const [day, column] of columns) expect(new Date(`${day}T00:00:00Z`).getUTCDay()).toBe(column)
  expect(await coveredBy(cal, 'Paint the walls')).toEqual(dates('2027-01-04', '2027-01-08'))
  expect(await coveredBy(cal, 'Build the shelves')).toEqual(dates('2027-01-13', '2027-01-24'))
  expect(await coveredBy(cal, 'Shopkeeper on site')).toEqual(dates('2027-01-11', '2027-01-31'))
  await cal.locator('[data-cal="next"]').click()
  await expect(cal.locator('[data-cal="now"]')).toHaveText('February 2027')
  expect(await coveredBy(cal, 'Shopkeeper on site')).toEqual(dates('2027-02-01', '2027-02-02'))
  expect(await coveredBy(cal, 'The shop opens')).toEqual(['2027-02-03'])
  await expect(cal.locator('[data-cal="next"]')).toBeDisabled()
  await cal.locator('[data-cal="today"]').click()
  await expect(cal.locator('[data-cal="now"]')).toHaveText('January 2027')
})

test('한 주의 막대는 겹치지 않고 같은 줄 높이에 놓인다', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await open(page)
    for (const cal of [shop(page), all(page)]) {
      const bad = await shown(cal).evaluateAll(months => months.flatMap(month => [...month.querySelectorAll('tbody tr')].flatMap(tr => {
        const boxes = [...tr.querySelectorAll('[data-cal="event"]')].map(el => ({ t: el.title, r: el.getBoundingClientRect() }))
        const out = []
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
          const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)
          const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
          if (x > 1 && y > 1) out.push(`${a.t} × ${b.t}`)
        }))
        const row = tr.getBoundingClientRect()
        for (const { t, r } of boxes) if (r.bottom > row.bottom + 1 || r.right > row.right + 1 || r.left < row.left - 1) out.push(`${t} leaves its week`)
        return out
      })))
      expect(bad).toEqual([])
    }
  }
})

test('기준일을 옮기면 나머지 날짜가 따라가고, 한계를 넘으면 이유를 말하며 멈춘다', async ({ page }) => {
  await open(page)
  const cal = shop(page)
  const date = cal.locator('[data-cal="date"]')
  await cal.locator('[data-cal="later"]').click()
  await expect(date).toHaveValue('2027-02-10')
  await expect(cal.locator('[data-cal="now"]')).toHaveText('February 2027')
  await expect(row(cal, 'The shop opens')).toContainText('Wed, Feb 10')
  await expect(row(cal, 'Look at the first two weeks')).toContainText('Wed, Feb 24')
  await expect(row(cal, 'Shopkeeper on site')).toContainText('Mon, Jan 11 – Tue, Feb 9')
  // The bar begins on a fixed day; the painting does not hang on the anchor at all.
  await cal.locator('[data-cal="prev"]').click()
  await expect(row(cal, 'Paint the walls')).toContainText('Mon, Jan 4 – Fri, Jan 8')
  await date.fill('2027-01-20')
  await expect(date).toHaveValue('2027-01-25')
  await expect(cal.locator('[data-cal="said"]')).toHaveText('The earliest date is Mon, Jan 25. The shelves need three weeks.')
  await cal.locator('[data-cal="reset"]').click()
  await expect(date).toHaveValue('2027-02-03')
  await expect(cal.locator('[data-cal="reset"]')).toHaveCount(0)
  await expect(cal.locator('[data-cal="said"]')).toBeEmpty()
})

test('쉬는 날에 걸린 일은 목록에 적힌다', async ({ page }) => {
  await open(page)
  const cal = shop(page)
  await expect(row(cal, 'Fire inspection').locator('[data-cal="off"]')).toHaveCount(0)
  await cal.locator('[data-cal="date"]').fill('2027-02-16')
  await expect(row(cal, 'Fire inspection')).toContainText('Tue, Feb 9')
  await expect(row(cal, 'Fire inspection').locator('[data-cal="off"]')).toHaveText('Falls on 대체공휴일')
  await cal.locator('[data-cal="date"]').fill('2027-02-20')
  await expect(row(cal, 'Fire inspection').locator('[data-cal="off"]')).toHaveText('Falls on Saturday')
})

test('일정을 누르면 목록의 그 줄로 가고, 키보드로도 된다', async ({ page }) => {
  await open(page)
  const cal = shop(page)
  await shown(cal).getByRole('button', { name: 'Fire inspection, Wed, Jan 27' }).click()
  await expect(row(cal, 'Fire inspection')).toBeFocused()
  await expect(row(cal, 'Fire inspection')).toBeInViewport()
  await cal.locator('[data-cal="next"]').focus()
  await page.keyboard.press('Enter')
  await shown(cal).getByRole('button', { name: 'The shop opens, Wed, Feb 3' }).focus()
  await page.keyboard.press('Enter')
  await expect(row(cal, 'The shop opens')).toBeFocused()
})

test('어느 시간대에서 봐도 같은 날이다', async ({ browser }) => {
  for (const timezoneId of ['Pacific/Kiritimati', 'Asia/Seoul', 'America/Los_Angeles']) {
    const context = await browser.newContext({ timezoneId })
    const page = await context.newPage()
    await login(page)
    await open(page)
    expect(await coveredBy(shop(page), 'Build the shelves'), timezoneId).toEqual(dates('2027-01-13', '2027-01-24'))
    await shop(page).locator('[data-cal="next"]').click()
    expect(await coveredBy(shop(page), 'The shop opens'), timezoneId).toEqual(['2027-02-03'])
    await context.close()
  }
})

test('모든 달을 한 번에 보이고, 인쇄에는 넘기던 달도 모두 나온다', async ({ page }) => {
  await open(page)
  await expect(shown(all(page))).toHaveCount(2)
  await expect(all(page).locator('[data-cal="next"]')).toHaveCount(0)
  await expect(all(page).locator('th').first()).toHaveText('Mon')
  await expect(shown(shop(page))).toHaveCount(1)
  await page.emulateMedia({ media: 'print' })
  for (const month of await shop(page).locator('[data-cal="month"]').all()) await expect(month).toBeVisible()
  await expect(shop(page).locator('[data-cal="next"]')).toBeHidden()
})

test('넘치지 않고 접근성 검사를 통과한다 — 1440 · 390 px', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await open(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    for (let i = 0; i < 2; i++) {
      expect((await wcag(page)).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([])
      if (i === 0) await shop(page).locator('[data-cal="next"]').click()
    }
  }
})

test('주요 날짜를 누르면 다른 달의 상세 일정에 초점이 가고, 기준일을 따라 바뀐다', async ({ page }) => {
  await open(page)
  const cal = shop(page)
  const card = cal.locator('[data-cal="highlight"]')
  await expect(card).toHaveCount(1)
  await expect(card).toHaveAccessibleName('The shop opens, Wed, Feb 3, 2027, In 22 days')
  await expect(cal.locator('[data-cal="today-date"]')).toHaveAttribute('datetime', '2027-01-12')
  await card.focus()
  await page.keyboard.press('Enter')
  await expect(cal.locator('[data-cal="now"]')).toHaveText('February 2027')
  await expect(row(cal, 'The shop opens')).toBeFocused()
  await expect(row(cal, 'The shop opens')).toBeInViewport()
  await cal.locator('[data-cal="later"]').click()
  await expect(card.locator('time')).toHaveAttribute('datetime', '2027-02-10')
  await expect(card).toContainText('In 29 days')
  await cal.locator('[data-cal="reset"]').click()
  await expect(card).toContainText('In 22 days')
})

test('여러 달에 걸친 기간은 한 번만 요약되고, 막대는 각 달의 목록으로 간다', async ({ page }) => {
  await open(page)
  const cal = all(page)
  const period = cal.locator('[data-cal="highlight"]').filter({ hasText: 'Print the catalogue' })
  await expect(period).toHaveCount(1)
  await expect(period).toContainText('Mon, Feb 22 – Fri, Mar 12')
  await expect(period).toContainText('19 days')
  const rows = row(cal, 'Print the catalogue')
  await expect(rows).toHaveCount(2)
  await shown(cal).last().locator('[data-cal="event"][title="Print the catalogue"]').first().click()
  await expect(rows.last()).toBeFocused()
  await period.click()
  await expect(rows.first()).toBeFocused()
})

test('휴대폰에서 주 이동은 한 줄, 월 이동은 44px 이상, 짧은 이름은 잘리지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  const cal = shop(page)
  await page.evaluate(() => document.fonts.ready)
  for (const key of ['prev', 'next', 'today']) {
    const box = await cal.locator(`[data-cal="${key}"]`).boundingBox()
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
  for (const action of ['later', 'reset']) {
    const top = await cal.locator('[data-cal="earlier"], [data-cal="date"], [data-cal="later"]').evaluateAll(controls =>
      controls.map(el => el.getBoundingClientRect().top))
    expect(top).toHaveLength(3)
    expect(new Set(top).size).toBe(1)
    await cal.locator(`[data-cal="${action}"]`).click()
    const clipped = await shown(cal).first().locator('[data-cal="event"]').evaluateAll(events =>
      events.filter(el => parseFloat(getComputedStyle(el).fontSize) < 12 || el.scrollWidth > el.clientWidth + 1).map(el => el.title))
    expect(clipped).toEqual([])
  }
})

test('오늘과 전후 날짜, 한국어 카드 세 개, 종류 선택과 숨기기', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const plan = {
    locale: 'ko', today: '2027-01-13', holidays: 'kr',
    kinds: [
      { id: 'show', label: '공연', tone: 'accent', solid: true },
      { id: 'tour', label: '투어', tone: 'success' },
      { id: 'setup', label: '준비', tone: 'info' },
    ],
    events: [
      { date: '2027-02-24', title: '세 번째 공연', short: '3차', kind: 'show', tentative: true },
      { date: '2027-01-12', title: '첫 번째 공연', short: '1차', kind: 'show', done: true },
      { date: '2027-01-13', title: '두 번째 공연', short: '2차', kind: 'show' },
      { start: '2027-01-11', end: '2027-02-05', title: '겨울 투어', short: '투어', kind: 'tour', tentative: true },
      { start: '2027-01-01', days: 31, title: '무대 준비', short: '준비', kind: 'setup' },
    ],
  }
  await page.route('**/api/doc?slug=guide&doc=calendar', route => route.fulfill({ json: { code: `
    const React = require('react')
    const {useMDXComponents} = require('@mdx-js/react')
    module.exports.default = function Examples() {
      const { Calendar } = useMDXComponents()
      const plan = ${JSON.stringify(plan)}
      return React.createElement(React.Fragment, null,
        React.createElement(Calendar, { ...plan, highlights: ['show', 'tour'] }),
        React.createElement(Calendar, { ...plan, highlights: false }))
    }` } }))
  await open(page)
  await page.evaluate(() => document.fonts.ready)
  const cal = shop(page)
  const cards = cal.locator('[data-cal="highlight"]')
  await expect(cards).toHaveCount(4)
  await expect(cards.nth(0)).toContainText('1일 전')
  await expect(cards.nth(1)).toContainText('오늘')
  await expect(cards.nth(2)).toHaveAccessibleName('세 번째 공연, 2027년 2월 24일 (수), 42일 후, 미확정')
  await expect(cards.nth(3)).toContainText('1월 11일 (월) – 2월 5일 (금)')
  await expect(all(page).locator('[data-cal="highlights"]')).toHaveCount(0)
  const dateTops = await cards.locator('time').evaluateAll(times => times.map(t => t.getBoundingClientRect().top))
  expect(dateTops).toHaveLength(3)
  expect(new Set(dateTops).size).toBe(1)
  expect(await coveredBy(cal, '겨울 투어')).toEqual(dates('2027-01-11', '2027-01-31'))
  await cards.nth(2).click()
  await expect(row(cal, '세 번째 공연')).toBeFocused()
  await expect(row(cal, '세 번째 공연')).toBeInViewport()
  await expect(cal.locator('[data-cal="now"]')).toHaveText('2027년 2월')
  expect(await shown(cal).locator('table').evaluate(el => getComputedStyle(el).animationName)).toBe('none')
  await cards.nth(3).click()
  await expect(row(cal, '겨울 투어')).toBeFocused()
  await expect(cal.locator('[data-cal="now"]')).toHaveText('2027년 1월')
  expect((await wcag(page)).violations.map(v => v.id)).toEqual([])
})
