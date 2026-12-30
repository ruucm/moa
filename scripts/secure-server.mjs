// Run behind the trusted TLS proxy only. Production values come from the service environment.
import { spawn } from 'node:child_process'
import { authenticator } from '../lib/admin-mfa.mjs'

const env = process.env
const origin = new URL(env.MOA_PUBLIC_ORIGIN)
if (origin.protocol !== 'https:' || origin.origin !== env.MOA_PUBLIC_ORIGIN ||
    env.MOA_NO_AUTH === '1' || !env.MOA_SECRET || env.MOA_SECRET.length < 32 ||
    !env.MOA_PASSWORD_HASH?.startsWith('scrypt:')) {
  throw new Error('Configure a canonical HTTPS origin, owner credentials, MFA and a fresh session secret')
}
authenticator('owner')
const port = env.MOA_BACKEND_PORT || '16001'
if (!/^\d+$/.test(port) || +port < 1024 || +port > 65535) throw new Error('Invalid internal port')
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port], {
  stdio: 'inherit',
  env: { ...env, MOA_HTTPS_ONLY: '1', MOA_NO_AUTH: '0', NEXT_TELEMETRY_DISABLED: '1' },
})
for (const signal of ['SIGTERM','SIGINT']) process.on(signal, () => child.kill(signal))
child.on('exit', (code, signal) => process.exit(code ?? (signal === 'SIGTERM' ? 0 : 1)))
