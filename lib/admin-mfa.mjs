import fs from 'node:fs'
import path from 'node:path'
import { Secret, TOTP } from 'otpauth'

// Provision only from the server console; a first web login cannot claim a second factor.
export const required = () => process.env.MOA_HTTPS_ONLY === '1' || !!process.env.MOA_ADMIN_TOTP_DIR
const accountPath = (id) => {
  const dir = process.env.MOA_ADMIN_TOTP_DIR
  if (!dir || !path.isAbsolute(dir) || !/^(owner|u_[a-z0-9]{6,64})$/i.test(id)) throw new Error('Invalid MFA configuration')
  return path.join(dir, id)
}
const tokenFor = (id, secret) => new TOTP({
  issuer: 'MOA', label: id, digits: 6, algorithm: 'SHA1', period: 30, secret,
})
export function provision(id) {
  const base = accountPath(id)
  fs.mkdirSync(base, {recursive: true, mode: 0o700})
  const keyFile = path.join(base, 'totp')
  fs.writeFileSync(keyFile, new Secret({size: 20}).base32, {flag: 'wx', mode: 0o600})
}
export function authenticator(id) {
  const file = path.join(accountPath(id), 'totp')
  const st = fs.lstatSync(file)
  if (!st.isFile() || (st.mode & 0o077)) throw new Error('Unsafe key permissions')
  const key = fs.readFileSync(file, 'utf8').trim()
  if (!/^[A-Z2-7]{32}$/.test(key)) throw new Error('Invalid second factor')
  return tokenFor(id, Secret.fromBase32(key))
}

export function acceptCode(id, token, timestamp = Date.now()) {
  if (typeof token !== 'string' || !/^\d{6}$/.test(token)) return false
  try {
    const delta = authenticator(id).validate({token, timestamp, window: 1})
    if (delta === null) return false
    const step = Math.floor(timestamp / 30000) + delta
    const dir = accountPath(id)
    // One process wins even if multiple Next workers see the same submission.
    fs.writeFileSync(path.join(dir, 'used-' + step), '', {mode: 0o600, flag: 'wx'})
    for (const name of fs.readdirSync(dir)) {
      if (/^used-\d+$/.test(name) && Number(name.slice(5)) < step - 4) {
        try { fs.unlinkSync(path.join(dir, name)) } catch {}
      }
    }
    return true
  } catch {
    return false
  }
}
