// Saved places on a document's maps (the hearts of <PlaceMap>), kept per signed-in account (lib/favorites.mjs).
// GET  /api/favorites?slug=&doc=              → { lists: { "<list>": ["<place id>", …] } }
// POST /api/favorites { slug, doc, list, id, on }  hearts (on: true) or un-hearts one place → { ids }
// POST /api/favorites { slug, doc, list, ids }     sets the whole list (a browser's own hearts joining the account's) → { ids }
// A shared-link guest has no account: the gate answers 401 and the map keeps its hearts in that browser.
import { buildIndex } from '../../../lib/content.mjs'
import { LIMITS, readFavorites, saveFavorites, toggleFavorite } from '../../../lib/favorites.mjs'
import { j, getAuth } from '../../../lib/api.mjs'

const isName = (value, max = LIMITS.idLength) => typeof value === 'string' && value.length > 0 && value.length <= max

// The account may read this project (members only their invited ones) and the document exists.
const check = (auth, slug, doc) => {
  if (!auth) return j({ error: 'Login required.' }, 401)
  if (!isName(slug) || !isName(doc)) return j({ error: 'A slug and a doc are required.' }, 400)
  if (auth.role !== 'admin' && !(auth.user.projects || []).includes(slug)) return j({ error: 'You do not have access to this project.' }, 403)
  const project = buildIndex().projects.find((p) => p.slug === slug)
  if (!project) return j({ error: 'Project not found: ' + slug }, 404)
  if (!project.docs.some((d) => d.slug === doc)) return j({ error: 'Document not found: ' + doc }, 404)
  return null
}

export async function GET(req) {
  const auth = getAuth(req)
  const url = new URL(req.url)
  const slug = url.searchParams.get('slug')
  const doc = url.searchParams.get('doc')
  const fail = check(auth, slug, doc)
  if (fail) return fail
  return j({ lists: readFavorites(auth, slug, doc) })
}

export async function POST(req) {
  const auth = getAuth(req)
  const body = await req.json().catch(() => ({}))
  const { slug, doc, id, on, ids } = body || {}
  const list = body && body.list != null ? body.list : ''
  const fail = check(auth, slug, doc)
  if (fail) return fail
  if (typeof list !== 'string' || list.length > LIMITS.listLength) return j({ error: 'A list name is up to ' + LIMITS.listLength + ' characters.' }, 400)
  if (Array.isArray(ids)) {
    if (ids.length > LIMITS.places || !ids.every((x) => isName(x))) return j({ error: 'Up to ' + LIMITS.places + ' place ids, each a non-empty string.' }, 400)
    return j({ ids: saveFavorites(auth, slug, doc, list, ids) })
  }
  if (!isName(id) || typeof on !== 'boolean') return j({ error: 'An id and on (true or false) are required.' }, 400)
  const current = readFavorites(auth, slug, doc)[list] || []
  if (on && !current.includes(id) && current.length >= LIMITS.places) return j({ error: 'A list keeps up to ' + LIMITS.places + ' places.' }, 400)
  return j({ ids: toggleFavorite(auth, slug, doc, list, id, on) })
}
