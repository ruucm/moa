import { isIP } from 'node:net'
import { createHmac } from 'node:crypto'
import { SECRET } from './auth.mjs'

const attempts = new Map()
const WINDOW = 60_000
export function throttle(key, limit, now = Date.now()) {
  const current = attempts.get(key)
  if (current && current.until > now) {
    if (current.n >= limit) return true
    current.n++
    return false
  }
  if (attempts.size >= 10000) {
    for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k)
    if (attempts.size >= 10000) return true
  }
  attempts.set(key, {n: 1, until: now + WINDOW})
  return false
}
export function clientIP(req) {
  // Only the loopback proxy in HTTPS mode may supply this value.
  const ip = req.headers.get('x-moa-client-ip')
  return process.env.MOA_HTTPS_ONLY === '1' && isIP(ip || '') ? ip : 'local'
}
export function principal(email) {
  return createHmac('sha256', SECRET).update('login:' + email.trim().toLowerCase()).digest('hex').slice(0, 20)
}
export function audit(event, ip, subject) {
  if (process.env.MOA_HTTPS_ONLY !== '1') return
  console.info(JSON.stringify({at: new Date().toISOString(), event, ip, subject}))
}
