// POST /api/login — { email?, password } → issues a cookie. Rate-limited to 5/min per IP.
// With email: team account login (users.json); without: legacy owner password (=admin).
import { verifyPassword, ownerSetCookie, userSetCookie, PASSWORD_HASH, SECRET } from '../../../lib/auth.mjs'
import { verifyUser } from '../../../lib/users.mjs'
import { j } from '../../../lib/api.mjs'

import { acceptCode, required } from '../../../lib/admin-mfa.mjs'
import { audit, clientIP, principal, throttle } from '../../../lib/signin.mjs'

export async function POST(req) {
  if (!SECRET) return j({error: 'Auth is not configured on this server.'}, 503)
  const ip = clientIP(req)
  const limited = (subject) => {
    audit('login.throttled', ip, subject)
    return Response.json({error: 'Too many attempts — try again in a minute.'},
      {status: 429, headers: {'Retry-After': '60', 'Cache-Control': 'no-store'}})
  }
  if (throttle('ip:' + ip, 5)) return limited()
  const {email = '', password, code} = (await req.json().catch(() => null)) || {}
  if (typeof email !== 'string' || email.length > 320 || typeof password !== 'string' || !password || password.length > 1024)
    return j({error: 'Please enter a password.'}, 400)

  const subject = principal(email)
  if (throttle('account:' + subject, 15)) return limited(subject)
  const user = email ? verifyUser(email, password) : null
  // Secure deployments separate the owner login from the team namespace.
  const owner = !user && (!email || !required()) && PASSWORD_HASH && verifyPassword(password)
  if (!user && !owner) {
    audit('login.denied', ip, subject)
    return j({error: email ? 'Incorrect email or password.' : 'Incorrect password.'}, 401)
  }
  if (required() && (owner || user.role === 'admin')) {
    if (!code) {
      audit('login.second_factor_required', ip, subject)
      return j({mfaRequired: true, error: 'Enter the six-digit code from your authenticator.'}, 401)
    }
    if (!acceptCode(owner ? 'owner' : user.id, code)) {
      audit('login.second_factor_denied', ip, subject)
      return j({mfaRequired: true, error: 'Invalid or expired code. Try a fresh code.'}, 401)
    }
  }
  audit('login.success', ip, subject)
  return Response.json({ok: true, role: user?.role || 'admin', name: user?.name}, {
    headers: {'Cache-Control': 'no-store', 'Set-Cookie': user ? userSetCookie(user) : ownerSetCookie()},
  })
}
