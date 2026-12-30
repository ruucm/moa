// Media in public/ that Next does not know about — served by pages/api/media, where next.config.mjs sends every path
// nothing else answered.
//
// `next start` lists public/ once, when it boots, and answers 404 for a file added later until the server restarts.
// Media is added all day (an agent saves an image next to the page it just wrote), so whatever Next did not find is
// looked up here on every request. `next dev` looks files up by itself; only paths that do not exist get this far.
//
// Access is not decided here: middleware.js has already matched the path against the login or the share scope, and
// refused dot segments. What this adds is that only a regular file inside public/ is ever sent. A symlink in public/
// is followed, as Next does — a project may link its media folder there.
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream'
import { PUBLIC } from './paths.mjs'

// The names Next's static files carry (its copy of `send`), so a file keeps its type when Next takes it over.
const TYPES = {
  avif: 'image/avif', bmp: 'image/bmp', gif: 'image/gif', heic: 'image/heic', ico: 'image/x-icon',
  jpeg: 'image/jpeg', jpg: 'image/jpeg', jxl: 'image/jxl', png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp',
  m4v: 'video/x-m4v', mov: 'video/quicktime', mp4: 'video/mp4', webm: 'video/webm',
  aac: 'audio/x-aac', flac: 'audio/x-flac', m4a: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav',
  css: 'text/css; charset=UTF-8', csv: 'text/csv; charset=UTF-8', htm: 'text/html; charset=UTF-8', html: 'text/html; charset=UTF-8',
  js: 'application/javascript; charset=UTF-8', json: 'application/json; charset=UTF-8', log: 'text/plain; charset=UTF-8',
  md: 'text/markdown; charset=UTF-8', mjs: 'application/javascript; charset=UTF-8', srt: 'application/x-subrip',
  txt: 'text/plain; charset=UTF-8', vtt: 'text/vtt; charset=UTF-8', wasm: 'application/wasm', xml: 'application/xml',
  otf: 'font/otf', ttf: 'font/ttf', woff: 'font/woff', woff2: 'font/woff2',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', stl: 'application/vnd.ms-pki.stl',
  pdf: 'application/pdf', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
const typeOf = (file) => TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream'

// First segments that are routes of the app — never media, whatever public/ holds.
const ROUTES = new Set(['_next', 'api', 'join', 'login', 'p', 'reset', 's'])

// The file that decoded path segments name → { file, stat }, or null. A Korean name may be stored decomposed (NFD)
// and asked for composed (NFC), or the other way round.
export const findMedia = (segments, root = PUBLIC) => {
  if (!segments.length || ROUTES.has(segments[0])) return null
  if (segments.some((s) => !s || s.startsWith('.') || /[/\\\0]/.test(s))) return null
  const name = segments.join('/')
  for (const form of new Set([name, name.normalize('NFC'), name.normalize('NFD')])) {
    const file = path.join(root, form)
    try {
      const stat = fs.statSync(file)
      if (stat.isFile()) return { file, stat }
    } catch { /* not under this spelling */ }
  }
  return null
}

// One byte range → { start, end }; null = send the whole file (no range, several ranges, or not understood);
// 'none' = the range lies past the end.
const parseRange = (header, size) => {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header || '').trim())
  if (!m || (!m[1] && !m[2]) || (m[1] && m[2] && Number(m[2]) < Number(m[1]))) return null
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  return start >= size || (!m[1] && Number(m[2]) === 0) ? 'none' : { start, end }
}

const NOT_FOUND = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
  + '<title>Not found</title><body style="font:16px/1.5 system-ui;margin:20vh auto;max-width:32ch;padding:0 1rem">'
  + '<p>This page could not be found.</p><p><a href="/">Go to all projects</a></p></body></html>'
const notFound = (req, res) => {
  const page = (req.headers.accept || '').includes('text/html')
  res.writeHead(404, { 'Content-Type': page ? 'text/html; charset=UTF-8' : 'text/plain; charset=UTF-8', 'Cache-Control': 'no-store' })
  res.end(req.method === 'HEAD' ? undefined : page ? NOT_FOUND : 'Not found')
}

// Answer a GET or HEAD (Node request and response) with the file the segments name. Same validators and headers as
// Next's own answer for a file in public/, so nothing changes for a browser when the server restarts and Next takes
// the file over.
export const sendMedia = (req, res, segments, root = PUBLIC) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end() }
  const found = findMedia(segments, root)
  if (!found) return notFound(req, res)
  const { file, stat: { size, mtime } } = found
  const modified = mtime.toUTCString() // whole seconds
  const tag = `"${size.toString(16)}-${mtime.getTime().toString(16)}"`
  const matches = (value) => value.split(',').some((v) => v.trim().replace(/^W\//, '') === tag)
  const notChangedSince = (date) => Date.parse(date) >= Date.parse(modified)
  const head = { 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=0', ETag: 'W/' + tag, 'Last-Modified': modified }

  const seen = req.headers['if-none-match']
  if (seen ? seen.trim() === '*' || matches(seen) : notChangedSince(req.headers['if-modified-since'])) {
    res.writeHead(304, head)
    return res.end()
  }

  const ifRange = req.headers['if-range']
  const usable = !ifRange || (ifRange.includes('"') ? matches(ifRange) : notChangedSince(ifRange))
  const range = usable ? parseRange(req.headers.range, size) : null
  if (range === 'none') { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end() }
  const { start, end } = range || { start: 0, end: size - 1 }
  if (range) head['Content-Range'] = `bytes ${start}-${end}/${size}`
  const begin = () => {
    res.writeHead(range ? 206 : 200, { ...head, 'Content-Type': typeOf(file), 'Content-Length': end - start + 1 })
  }
  if (req.method === 'HEAD' || !size) { begin(); return res.end() }

  // Headers go out only once the file is open, so one that was just removed is still a 404.
  return new Promise((resolve) => {
    const stream = fs.createReadStream(file, { start, end, highWaterMark: 256 * 1024 })
    stream.once('error', () => { if (!res.headersSent) notFound(req, res); resolve() })
    stream.once('open', () => {
      begin()
      pipeline(stream, res, () => resolve()) // closes the file as well when the reader leaves (a video seek, a closed tab)
    })
  })
}
