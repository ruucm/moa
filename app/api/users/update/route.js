// POST /api/users/update — { id, disabled } disable/enable · { id, remove: true } delete ·
// { id, projects } project access · { id, canShare } let a member create share links, or stop it (admin only)
// Blocks disabling/deleting the last admin account — prevents accidentally locking yourself out.
// A member's share links follow the account: they stop while it is disabled, can't share or lacks the project,
// and are deleted with it (lib/shares.mjs).
import { readUsers, setUserDisabled, removeUser, setUserProjects, setUserCanShare } from '../../../../lib/users.mjs'
import { removeSharesBy } from '../../../../lib/shares.mjs'
import { j, guardAdmin } from '../../../../lib/api.mjs'

export async function POST(req) {
  const denied = guardAdmin(req)
  if (denied) return denied
  const { id, disabled, remove, projects, canShare } = await req.json().catch(() => ({}))
  if (!id) return j({ error: 'An id is required.' }, 400)
  if (projects !== undefined) {
    const r = setUserProjects(id, projects)
    return j(r, r.error ? 400 : 200)
  }
  if (canShare !== undefined) {
    if (typeof canShare !== 'boolean') return j({ error: 'canShare must be true or false.' }, 400)
    const r = setUserCanShare(id, canShare)
    return j(r, r.error ? 400 : 200)
  }

  const target = readUsers().users.find((u) => u.id === id)
  if (target && target.role === 'admin' && (remove || disabled)) {
    const admins = readUsers().users.filter((u) => u.role === 'admin' && !u.disabled)
    // Not a full lockout since legacy owner password login still works, but block it as a safeguard
    if (admins.length <= 1) return j({ error: 'The last admin account cannot be disabled or deleted.' }, 400)
  }

  if (remove) {
    const r = removeUser(id)
    if (!r.error) removeSharesBy(id)
    return j(r, r.error ? 400 : 200)
  }
  const r = setUserDisabled(id, !!disabled)
  return j(r, r.error ? 400 : 200)
}
