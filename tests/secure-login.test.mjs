import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { acceptCode, authenticator, provision } from '../lib/admin-mfa.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(),'moa-test-only-'))
process.env.MOA_CONTENT_ROOT = root
process.env.MOA_ADMIN_TOTP_DIR = path.join(root, 'mfa')
process.env.MOA_SECRET = randomBytes(32).toString('hex')
process.env.MOA_HTTPS_ONLY = '1'
const pw = randomBytes(24).toString('base64url')
const {scryptSync} = await import('node:crypto')
const salt = randomBytes(16).toString('hex')
process.env.MOA_PASSWORD_HASH = 'scrypt:' + salt + ':' + scryptSync(pw, salt, 32).toString('hex')
const {POST} = await import('../app/api/login/route.js')
const {shareSetCookie, userSetCookie, isOwner} = await import('../lib/auth.mjs')
const {clientIP, throttle} = await import('../lib/signin.mjs')
const {createUser} = await import('../lib/users.mjs')
test.after(() => fs.rmSync(root,{recursive:true, force:true}))
function signin(ip, body) {
  return POST(new Request('https://moa.example.org/api/login', {
    method:'POST', headers:{'x-moa-client-ip':ip}, body: JSON.stringify(body)
  }))
}
test('owner: require an enrolled second factor; reject absent and reused OTP',async()=>{
  const login = code => signin('192.0.2.1',{password:pw,code})
  assert.equal((await login('000000')).status,401)
  provision('owner')
  assert.throws(()=>provision('owner'))
  const p = await login()
  assert.equal((await p.json()).mfaRequired,true)
  assert.equal(p.headers.has('set-cookie'),false)
  const code = authenticator('owner').generate()
  const r = await login(code)
  assert.equal(r.status,200)
  const cookie = r.headers.get('set-cookie')
  assert.match(cookie,/HttpOnly; SameSite=Lax; Secure; Max-Age=43200/)
  assert.ok(isOwner(new Request('https://moa.example.org/', {headers:{cookie:cookie.split(';')[0]}})))
  assert.equal((await login(code)).status,401)
})
test('team admin requires their own enrollment, regular member can still sign in',async()=>{
  const add = role => createUser({email:role+'@example.org',name:role,password:pw,role}).user
  const admin = add('admin')
  const member = add('member')
  const send = (u,code) => signin('192.0.2.2',{email:u.email,password:pw,code})
  assert.equal((await send(admin)).status,401)
  provision(admin.id)
  assert.equal((await send(admin,authenticator(admin.id).generate())).status,200)
  assert.equal((await send(member)).status,200)
  assert.match(userSetCookie(member),/; Secure;/)
  assert.match(shareSetCookie({}),/; Secure;/)
})
test('sixth request throttled and forwarded headers alone are not trusted', async()=>{
  const req = new Request('https://moa.example.org/', {headers:{'x-forwarded-for':'203.0.113.9'}})
  assert.equal(clientIP(req),'local')
  for(let n=0;n<5;n++) assert.equal((await signin('192.0.2.9',{})).status,400)
  assert.equal((await signin('192.0.2.9',{})).status,429)
  assert.equal(throttle('window',1,0),false)
  assert.equal(throttle('window',1,1),true)
  assert.equal(throttle('window',1,60000),false)
  assert.equal(acceptCode('owner','x'),false)
})
