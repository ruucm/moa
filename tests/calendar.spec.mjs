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
