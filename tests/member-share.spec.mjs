import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { reviewRoot } from '../scripts/review-fixtures.mjs'
import { login } from './review-session.mjs'
import { scanSources } from '../lib/shares.mjs'

// A member an admin allows to share makes links for the documents of their projects, and sees and revokes their own.
// Their links never open more than they may now: while sharing, the project or the account is taken away the link
// stops, and it works again once that is undone. A member's link opens no review proxy.
test.describe.configure({ mode: 'serial' })

const fixtureFiles = ['users.json', 'shares.json'].map((name) => path.join(reviewRoot, name))
const proxyDoc = path.join(reviewRoot, 'projects', 'moa-design', 'share-proxy.mdx')
const MEMBER = 'review-member'
const overview = '더 명확하게, 더 편안하게'
let saved

test.beforeAll(() => {
  saved = fixtureFiles.map((file) => [file, fs.readFileSync(file)])
  // A page that names a live review tool, like an episode page naming api="/studio/<episode>".
  fs.writeFileSync(proxyDoc, `export const title = 'Live review'\nexport const group = '검수'\nexport const order = 31\n\n# Live review\n\n<div data-api="/studio/review-episode" />\n\nA page that embeds a review tool.\n`)
})
test.afterAll(() => {
  for (const [file, contents] of saved) fs.writeFileSync(file, contents)
  fs.rmSync(proxyDoc, { force: true })
})

const update = (request, body) => request.post('/api/users/update', { data: { id: MEMBER, ...body } })
const memberLinks = async (request) => (await (await request.get('/api/share')).json()).shares.filter((s) => s.createdBy === MEMBER)
// The scope a guest's cookie carries — readable, only its signature is secret.
const guestScope = async (context) => {
  const cookie = (await context.cookies()).find((c) => c.name === 'moa_share')
  return cookie ? JSON.parse(Buffer.from(cookie.value.split('.')[0], 'base64url').toString('utf8')) : null
}
async function memberPage(browser, baseURL) {
  const context = await browser.newContext({ baseURL })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const page = await context.newPage()
  await login(page, 'member@moa.example')
  return { context, page }
}
async function openSettings(page, tab) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Workspace menu' }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('tab', { name: tab, exact: true }).click()
  return dialog
}
// Where a link sends a new visitor: the document, or the login page once it no longer works.
const entry = async (request, token) => (await request.get(`/s/${token}`, { maxRedirects: 0 })).headers().location

test('a member shares only after an admin allows it, and only the documents of their projects', async ({ page, browser, baseURL }) => {
  await login(page)
  const { context, page: member } = await memberPage(browser, baseURL)

  // Not allowed yet: no Share button, no menu entry, and the API refuses.
  await member.goto('/p/moa-design/overview')
  await expect(member.getByRole('heading', { name: overview, level: 1 })).toBeVisible()
  await expect(member.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0)
  expect((await member.request.post('/api/share', { data: { slug: 'moa-design', doc: 'overview' } })).status()).toBe(403)
  expect((await member.request.get('/api/share')).status()).toBe(403)
  await member.goto('/')
  await member.getByRole('button', { name: 'Workspace menu' }).click()
  await expect(member.getByRole('button', { name: 'Log out' })).toBeVisible()
  await expect(member.getByRole('button', { name: 'Shared links' })).toHaveCount(0)

  // The admin allows it: Settings → Team members → Edit access → Sharing.
  const dialog = await openSettings(page, 'Team members')
  // The fixture member's own row: other suites may leave accounts of their own behind.
  const row = dialog.locator('[class*="_memberItem__"]').filter({ hasText: 'member@moa.example' })
  await row.getByRole('button', { name: 'Edit access', exact: true }).click()
  const sharing = row.getByRole('group', { name: 'Sharing' })
  const allowed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/users/update' && r.request().postDataJSON()?.canShare === true)
  await sharing.getByRole('checkbox', { name: 'Can create share links' }).check()
  expect((await allowed).ok()).toBeTruthy()
  await expect(dialog.getByText('팀원 예시 can now create share links.')).toBeVisible()
  await expect(row.getByText(/· Can create share links$/)).toBeVisible()
  expect((await (await page.request.get('/api/users')).json()).users.find((u) => u.id === MEMBER).canShare).toBe(true)

  // Now the member has the button. The link it copies remembers the member.
  await member.goto('/p/moa-design/overview')
  await member.getByRole('button', { name: 'Share', exact: true }).click()
  await expect(member.getByRole('button', { name: 'Link copied', exact: true })).toBeVisible()
  const url = await member.evaluate(() => navigator.clipboard.readText())
  expect(url).toMatch(new RegExp(`^${baseURL}/s/[\\w-]+$`))
  const token = url.split('/s/')[1]
  const [mine] = (await (await member.request.get('/api/share')).json()).shares
  expect(mine).toMatchObject({ token, slug: 'moa-design', doc: 'overview', createdBy: MEMBER, active: true })
  expect((await (await member.request.get('/api/share')).json()).shares).toHaveLength(1) // only their own

  // Sharing again keeps the link; a project they are not in is refused.
  expect((await (await member.request.post('/api/share', { data: { slug: 'moa-design', doc: 'overview' } })).json()).share.token).toBe(token)
  // An admin account still gets the document's one admin link, made earlier with the owner password.
  const admins = (await (await page.request.post('/api/share', { data: { slug: 'moa-design', doc: 'overview' } })).json()).share
  expect(admins.token).toBe('review-document-link-only')
  expect(admins.createdBy).toBeUndefined()
  const outside = await member.request.post('/api/share', { data: { slug: 'product-research', doc: 'overview' } })
  expect(outside.status()).toBe(403)
  expect((await outside.json()).error).toBe('You do not have access to this project.')

  // A guest opens it.
  const guest = await browser.newContext({ baseURL })
  const view = await guest.newPage()
  await view.goto(`/s/${token}`)
  await expect(view.getByRole('heading', { name: overview, level: 1 })).toBeVisible()
  await expect(view.getByText('Shared document', { exact: true })).toBeVisible()
  await guest.close()
  await context.close()
})

test("a member's link opens no review proxy, an admin's does", async ({ page, browser, baseURL }) => {
  await login(page)
  const { context, page: member } = await memberPage(browser, baseURL)
  const made = (request) => request.post('/api/share', { data: { slug: 'moa-design', doc: 'share-proxy' } }).then((r) => r.json())
  const adminLink = (await made(page.request)).share
  const memberLink = (await made(member.request)).share
  expect(adminLink.token).not.toBe(memberLink.token) // a link per maker
  expect(adminLink.api).toEqual(['/studio/review-episode']) // the episode the page names, not the whole studio
  expect(memberLink.api).toEqual([])

  for (const [link, proxies] of [[adminLink, ['/studio/review-episode']], [memberLink, []]]) {
    const guest = await browser.newContext({ baseURL })
    const view = await guest.newPage()
    await view.goto(`/s/${link.token}`)
    await expect(view.getByRole('heading', { name: 'Live review', level: 1 })).toBeVisible()
    expect((await guestScope(guest)).a).toEqual(proxies)
    // The gate. The review server proxies nothing, so a path let through ends in a 404 instead of a 401.
    const status = (p) => view.request.get(p).then((r) => r.status())
    expect(await status('/studio/review-episode/progress')).toBe(proxies.length ? 404 : 401)
    expect(await status('/studio/projects')).toBe(401) // every episode's list
    expect(await status('/studio/progress')).toBe(401) // the board of every episode
    expect(await status('/studio/other-episode/progress')).toBe(401)
    expect(await status('/studio/review-episode-2/progress')).toBe(401) // a segment, not a prefix of a name
    await guest.close()
  }
  await context.close()
})

test('a page opens the review proxy paths it names, down to the episode', () => {
  const scan = (text) => scanSources([{ file: 'page.mdx', text }]).api
  expect(scan('<StageProgress api="/studio/586_전문가형_약국" stage="p3" />')).toEqual(['/studio/586_전문가형_약국'])
  expect(scan('<ClipReview api="/studio/586_%EC%95%BD%EA%B5%AD" />')).toEqual(['/studio/586_약국'])
  expect(scan('<StageProgress api="/studio/a" />\n<ClipReview api="/studio/b" />')).toEqual(['/studio/a', '/studio/b'])
  expect(scan('<ProductionBoard api="/studio" />')).toEqual(['/studio']) // the board shows every episode
  expect(scan('<ClipReview api={`/studio/${episode}`} />')).toEqual(['/studio']) // built in code: the whole proxy, as before
  expect(scan('<ClipReview api="/reviewapi2" />')).toEqual(['/reviewapi2'])
  expect(scan('![x](/studio-notes/a.png) <a href="/studios/b">b</a>')).toEqual([])
})

test("a member's link stops while sharing, the project or the account is taken away, and comes back", async ({ page, browser, baseURL }) => {
  await login(page)
  const [link] = (await memberLinks(page.request)).filter((s) => s.doc === 'overview')
  expect(link).toBeTruthy()
  const guest = await browser.newContext({ baseURL })
  const view = await guest.newPage()
  await view.goto(`/s/${link.token}`)
  await expect(view.getByRole('heading', { name: overview, level: 1 })).toBeVisible()
  const works = async () => {
    expect(await entry(page.request, link.token)).toBe('/p/moa-design/overview')
    expect((await view.request.get('/api/doc?slug=moa-design&doc=overview')).status()).toBe(200)
  }
  const stopped = async (reason) => {
    expect(await entry(page.request, link.token)).toMatch(/^\/login\?msg=/)
    // The guest who already opened it is cut off too — the doc API checks on every request.
    const doc = await view.request.get('/api/doc?slug=moa-design&doc=overview')
    expect(doc.status()).toBe(403)
    expect((await doc.json()).error).toBe('This share link has been revoked or expired.')
    const listed = (await memberLinks(page.request)).find((s) => s.token === link.token)
    expect(listed).toMatchObject({ active: false, reason })
  }

  await update(page.request, { canShare: false })
  await stopped('Its creator is no longer allowed to share documents.')
  // The admin's list shows who made it and why it is paused.
  const dialog = await openSettings(page, 'Shared links')
  const row = dialog.getByText('by 팀원 예시').first().locator('xpath=ancestor::div[contains(@class, "_row__")][1]')
  await expect(row.getByText('Paused', { exact: true })).toBeVisible()
  await expect(row.getByText('Its creator is no longer allowed to share documents.')).toBeVisible()
  await page.keyboard.press('Escape')
  await update(page.request, { canShare: true })
  await works()

  await update(page.request, { projects: ['brand-notes'] })
  await stopped('Its creator no longer has access to this project.')
  await update(page.request, { projects: ['moa-design', 'brand-notes'] })
  await works()

  await update(page.request, { disabled: true })
  await stopped('The account that created it is disabled.')
  await update(page.request, { disabled: false })
  await works()
  await guest.close()
})

test('a member revokes their own links, and only those', async ({ page, browser, baseURL }) => {
  await login(page)
  const { context, page: member } = await memberPage(browser, baseURL)
  // The admin's link to the same document is not the member's to revoke.
  const other = await member.request.post('/api/share/remove', { data: { token: 'review-document-link-only' } })
  expect(other.status()).toBe(404)
  expect((await (await page.request.get('/api/share')).json()).shares.some((s) => s.token === 'review-document-link-only')).toBe(true)

  const [link] = (await memberLinks(page.request)).filter((s) => s.doc === 'overview')
  await member.goto('/')
  await member.getByRole('button', { name: 'Workspace menu' }).click()
  await member.getByRole('button', { name: 'Shared links' }).click()
  const dialog = member.getByRole('dialog', { name: 'Shared links' })
  await expect(dialog.getByText('Documents you shared')).toBeVisible()
  await expect(dialog.getByText(overview, { exact: true })).toBeVisible()
  await expect(dialog.getByText(/by /)).toHaveCount(0) // their own list doesn't name the maker
  const row = dialog.getByText(overview, { exact: true }).locator('xpath=ancestor::div[contains(@class, "_row__")][1]')
  await row.getByRole('button', { name: 'Revoke', exact: true }).click()
  await expect(dialog.getByText('Share link revoked.')).toBeVisible()
  await expect(dialog.getByText(overview, { exact: true })).toHaveCount(0)
  expect(await entry(page.request, link.token)).toMatch(/^\/login\?msg=/)
  expect(await entry(page.request, 'review-document-link-only')).toBe('/p/moa-design/overview')
  await context.close()
})

test("deleting a member deletes the member's links", async ({ page }) => {
  await login(page)
  expect((await memberLinks(page.request)).length).toBeGreaterThan(0) // the proxy page's link from above
  expect((await update(page.request, { remove: true })).ok()).toBeTruthy()
  expect(await memberLinks(page.request)).toEqual([])
  expect((await (await page.request.get('/api/share')).json()).shares.some((s) => s.token === 'review-document-link-only')).toBe(true)
})
