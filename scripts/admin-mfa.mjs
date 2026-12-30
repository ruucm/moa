import QRCode from 'qrcode'
import { provision, authenticator } from '../lib/admin-mfa.mjs'

const [action, id] = process.argv.slice(2)
if (!id || !['init', 'show'].includes(action)) {
  console.error('Usage: MOA_ADMIN_TOTP_DIR=/private/path node scripts/admin-mfa.mjs init|show owner|u_ID')
  process.exit(2)
}
if (action === 'init') {
  provision(id)
  console.log('Second factor provisioned. Run show from your private terminal to enroll.')
} else {
  if (!process.stdout.isTTY) throw new Error('Use a private terminal; do not redirect this output.')
  const uri = authenticator(id).toString()
  console.log(await QRCode.toString(uri, {type:'terminal', small:true}))
  console.log('Scan with your authenticator. Keep this QR code private and close this terminal.')
}
