// POST /api/share/remove — { token } revoke a share. An admin revokes any link; a member who may share, their own.
// The doc API is blocked immediately; only already-issued media cookies linger for up to 6 hours.
import { removeShare } from '../../../../lib/shares.mjs'
import { canShareDocs } from '../../../../lib/users.mjs'
import { j, getAuth } from '../../../../lib/api.mjs'

export async function POST(req) {
  const auth = getAuth(req)
  if (!auth) return j({ error: 'Login required.' }, 401)
  if (auth.role !== 'admin' && !canShareDocs(auth.user)) return j({ error: 'You do not have permission to share documents.' }, 403)
  const { token } = await req.json().catch(() => ({}))
  return removeShare(String(token || ''), auth.role === 'admin' ? null : auth.user.id)
    ? j({ ok: true })
    : j({ error: 'No such token.' }, 404)
}
