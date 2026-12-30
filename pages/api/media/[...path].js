// GET /<folder>/<file> — a file in public/ that was added after the server started (see lib/media.mjs).
// next.config.mjs rewrites a path here only when no page, route or listed file answered it; the gate in middleware.js
// has run on the original path by then. A Pages Router route, because an App Router one cannot send Content-Length,
// which video players and download bars need.
import { sendMedia } from '../../../lib/media.mjs'

export const config = { api: { bodyParser: false, externalResolver: true, responseLimit: false } }

export default function handler(req, res) {
  return sendMedia(req, res, [req.query.path].flat().filter((s) => s !== undefined))
}
