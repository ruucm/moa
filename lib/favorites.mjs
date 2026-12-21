// Saved places on a document's maps (the hearts of <PlaceMap>) — each account keeps its own, in favorites.json at the
// content root (untracked, like pins.json):
//   { "<account>": { "<project slug>": { "<doc slug>": { "<list>": ["<place id>", …] } } } }, the latest first.
// The account is "owner" for the owner password and "user:<id>" for a team account. A list is one map's (its
// `favorites.key`, else its `id`), so two maps on a page that name the same key keep one list.
import fs from 'node:fs'
import { FAVORITES } from './paths.mjs'

export const LIMITS = { places: 500, idLength: 200, listLength: 120 }

const read = () => {
  try { return JSON.parse(fs.readFileSync(FAVORITES, 'utf8')) } catch { return {} }
}
// Whole file at once: a reader never sees half of it.
const write = (all) => {
  const tmp = `${FAVORITES}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n')
  fs.renameSync(tmp, FAVORITES)
}

const account = (auth) => (auth.user ? `user:${auth.user.id}` : 'owner')
const clean = (ids) => [...new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && id && id.length <= LIMITS.idLength))].slice(0, LIMITS.places)

// The account's lists on one document: { "<list>": [ids] }.
export const readFavorites = (auth, slug, doc) => {
  const lists = ((read()[account(auth)] || {})[slug] || {})[doc] || {}
  return Object.fromEntries(Object.entries(lists).map(([list, ids]) => [list, clean(ids)]).filter(([, ids]) => ids.length))
}

// Sets one list (an empty list removes it, and the document, project and account entries it leaves empty).
export const saveFavorites = (auth, slug, doc, list, ids) => {
  const all = read()
  const who = account(auth)
  const next = clean(ids)
  const mine = { ...(all[who] || {}) }
  const project = { ...(mine[slug] || {}) }
  const lists = { ...(project[doc] || {}) }
  if (next.length) lists[list] = next
  else delete lists[list]
  if (Object.keys(lists).length) project[doc] = lists
  else delete project[doc]
  if (Object.keys(project).length) mine[slug] = project
  else delete mine[slug]
  if (Object.keys(mine).length) all[who] = mine
  else delete all[who]
  write(all)
  return next
}

// Hearts one place (to the front of its list) or takes it off.
export const toggleFavorite = (auth, slug, doc, list, id, on) => {
  const current = (readFavorites(auth, slug, doc)[list] || []).filter((x) => x !== id)
  return saveFavorites(auth, slug, doc, list, on ? [id, ...current] : current)
}
