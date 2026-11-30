// Share links
// GET  /api/share            → { shares: [...] } — every link for an admin; their own links for a member who may share
// POST /api/share { slug, doc } → { share } (if one exists, keeps the token and refreshes the scope)
//   An admin shares any document, with its one admin link. A member shares a document of their projects once an
//   admin allows it (users.json canShare), with a link of their own that stops working when they lose that
//   (lib/shares.mjs).
// The middleware lets members through to here; this handler decides, from users.json on every request.
import { listShares, createShare } from '../../../lib/shares.mjs'
import { canAccessProject, canShareDocs } from '../../../lib/users.mjs'
import { j, getAuth } from '../../../lib/api.mjs'

const NOT_ALLOWED = 'You do not have permission to share documents.'

export async function GET(req) {
  const auth = getAuth(req)
  if (!auth) return j({ error: 'Login required.' }, 401)
  if (auth.role !== 'admin' && !canShareDocs(auth.user)) return j({ error: NOT_ALLOWED }, 403)
  return j({ shares: listShares(auth) })
}

export async function POST(req) {
  const auth = getAuth(req)
  if (!auth) return j({ error: 'Login required.' }, 401)
  const { slug, doc } = await req.json().catch(() => ({}))
  if (!slug || !doc) return j({ error: 'slug and doc are required.' }, 400)
  if (auth.role !== 'admin') {
    if (!canShareDocs(auth.user)) return j({ error: NOT_ALLOWED }, 403)
    if (!canAccessProject(auth.user, String(slug))) return j({ error: 'You do not have access to this project.' }, 403)
  }
  const out = createShare(String(slug), String(doc), auth.role === 'admin' ? null : auth.user.id)
  return out.error ? j(out, 404) : j(out)
}
