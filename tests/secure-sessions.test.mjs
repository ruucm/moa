import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-session-test-'))
process.env.MOA_CONTENT_ROOT = root
process.env.MOA_SECRET = randomBytes(32).toString('hex')
process.env.MOA_HTTPS_ONLY = '1'
const password = randomBytes(18).toString('hex')
const { createInvite, createReset, createUser, findUserByEmail, setUserDisabled } = await import('../lib/users.mjs')
const { userSetCookie } = await import('../lib/auth.mjs')
const { getAuth } = await import('../lib/api.mjs')
const { POST: signup } = await import('../app/api/signup/route.js')
const { POST: reset } = await import('../app/api/reset-password/route.js')
const request = data => new Request('https://moa.example.org/', { method: 'POST', body: JSON.stringify(data) })
test.after(() => fs.rmSync(root, { recursive: true, force: true }))

test('an admin invitation or reset never issues an authenticated session', async () => {
  const email = 'invite@example.org'
  const { token } = createInvite('admin')
  const join = await signup(request({ token, email, name: 'New admin', password }))
  assert.equal((await join.json()).requireLogin, true)
  assert.equal(join.headers.has('set-cookie'), false)
  const link = createReset(findUserByEmail(email).id)
  const change = await reset(request({ token: link.token, password }))
  assert.equal((await change.json()).requireLogin, true)
  assert.equal(change.headers.has('set-cookie'), false)
})

test('role changes and reactivation do not elevate or restore an old API session', () => {
  const { user } = createUser({ email: 'reader@example.org', name: 'Reader', password })
  const read = account => new Request('https://moa.example.org/', {
    headers: { cookie: userSetCookie(account).split(';')[0] },
  })
  const session = read(user)
  assert.equal(getAuth(session)?.role, 'member')
  assert.equal(getAuth(read({ ...user, role: 'admin' })), null)
  setUserDisabled(user.id, true)
  setUserDisabled(user.id, false)
  assert.equal(getAuth(session), null)
})
