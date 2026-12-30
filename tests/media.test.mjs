// Files added to public/ after the server started — node --test tests/media.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { findMedia, sendMedia } from '../lib/media.mjs'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-media-test-'))
const root = path.join(base, 'public')
fs.mkdirSync(path.join(root, 'my-project'), { recursive: true })
const bytes = randomBytes(3_000_001) // more than a few chunks
fs.writeFileSync(path.join(root, 'my-project', 'clip.mp4'), bytes)
fs.writeFileSync(path.join(root, 'my-project', 'empty.txt'), '')
fs.writeFileSync(path.join(root, 'my-project', '.env'), 'hidden')
fs.writeFileSync(path.join(base, 'secret.txt'), 'outside')
fs.writeFileSync(path.join(root, 'my-project', '한글 사진 (1).png'.normalize('NFD')), 'nfd')
fs.mkdirSync(path.join(root, 's'))
fs.writeFileSync(path.join(root, 's', 'x.txt'), 'route name')
fs.mkdirSync(path.join(base, 'elsewhere'))
fs.writeFileSync(path.join(base, 'elsewhere', 'a.jpg'), 'linked')
fs.symlinkSync(path.join(base, 'elsewhere'), path.join(root, 'linked'))

const server = http.createServer((req, res) => sendMedia(req, res, req.url.split('/').slice(1).map(decodeURIComponent), root))
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
const origin = `http://127.0.0.1:${server.address().port}`
test.after(() => { server.close(); server.closeAllConnections(); fs.rmSync(base, { recursive: true, force: true }) })

const ask = async (url, headers = {}, method = 'GET') => {
  const res = await fetch(origin + url, { method, headers })
  return { status: res.status, header: (name) => res.headers.get(name), body: Buffer.from(await res.arrayBuffer()) }
}

test('sends the whole file with its type and size', async () => {
  const res = await ask('/my-project/clip.mp4')
  assert.equal(res.status, 200)
  assert.equal(res.header('content-type'), 'video/mp4')
  assert.equal(res.header('content-length'), String(bytes.length))
  assert.equal(res.header('accept-ranges'), 'bytes')
  assert.ok(bytes.equals(res.body))
})

test('sends the byte range a video player asks for', async () => {
  const last = bytes.length - 1
  for (const [range, start, end] of [['bytes=0-1', 0, 1], ['bytes=300000-', 300000, last], ['bytes=-10', last - 9, last], ['bytes=5-99999999', 5, last]]) {
    const res = await ask('/my-project/clip.mp4', { range })
    assert.equal(res.status, 206, range)
    assert.equal(res.header('content-range'), `bytes ${start}-${end}/${bytes.length}`)
    assert.equal(res.header('content-length'), String(end - start + 1))
    assert.ok(bytes.subarray(start, end + 1).equals(res.body), range)
  }
  const past = await ask('/my-project/clip.mp4', { range: `bytes=${bytes.length}-` })
  assert.equal(past.status, 416)
  assert.equal(past.header('content-range'), `bytes */${bytes.length}`)
  for (const range of ['bytes=9-3', 'bytes=0-1,5-6', 'items=0-1', 'bytes=-']) // sent whole
    assert.equal((await ask('/my-project/clip.mp4', { range })).status, 200, range)
})

test('validators — 304 for an unchanged file, the whole file when If-Range is stale', async () => {
  const first = await ask('/my-project/clip.mp4', {}, 'HEAD')
  const etag = first.header('etag')
  const modified = first.header('last-modified')
  const status = async (headers) => (await ask('/my-project/clip.mp4', headers)).status
  assert.equal(await status({ 'if-none-match': etag }), 304)
  assert.equal(await status({ 'if-none-match': '"other"', 'if-modified-since': modified }), 200)
  assert.equal(await status({ 'if-modified-since': modified }), 304)
  assert.equal(await status({ range: 'bytes=0-1', 'if-range': etag }), 206)
  assert.equal(await status({ range: 'bytes=0-1', 'if-range': '"other"' }), 200)
})

test('HEAD sends no body, an empty file is empty, nothing else is allowed', async () => {
  const head = await ask('/my-project/clip.mp4', {}, 'HEAD')
  assert.equal(head.header('content-length'), String(bytes.length))
  assert.equal(head.body.length, 0)
  const empty = await ask('/my-project/empty.txt')
  assert.deepEqual([empty.status, empty.body.length], [200, 0])
  assert.equal((await ask('/my-project/clip.mp4', {}, 'POST')).status, 405)
})

test('a file added, changed or removed later is seen at once', async () => {
  const file = path.join(root, 'my-project', 'new.jpg')
  const now = async () => { const res = await ask('/my-project/new.jpg'); return res.status === 200 ? String(res.body) : res.status }
  assert.equal(await now(), 404)
  fs.writeFileSync(file, 'one')
  assert.equal(await now(), 'one')
  fs.writeFileSync(file, 'second')
  assert.equal(await now(), 'second')
  fs.unlinkSync(file)
  assert.equal(await now(), 404)
})

test('finds a Korean name in either spelling, and follows a linked folder', async () => {
  for (const form of ['NFC', 'NFD'])
    assert.equal(String((await ask('/my-project/' + encodeURIComponent('한글 사진 (1).png'.normalize(form)))).body), 'nfd', form)
  assert.equal(String((await ask('/linked/a.jpg')).body), 'linked')
})

test('never leaves public/, lists a folder, or sends a hidden file or a route name', async () => {
  for (const url of ['/', '/my-project', '/my-project/', '/my-project/.env', '/s/x.txt', '/api/x', '/my-project/none.png'])
    assert.equal((await ask(url)).status, 404, url)
  for (const segments of [[], ['..', 'secret.txt'], ['my-project', '..', '..', 'secret.txt'], ['my-project/../../secret.txt'], ['my-project\\..\\..\\secret.txt'], ['my-project', 'clip.mp4\0.png']])
    assert.equal(findMedia(segments, root), null, segments.join('/'))
  assert.match(String((await ask('/none', { accept: 'text/html' })).body), /could not be found/)
})

test('closes the file when the reader leaves early', { skip: !fs.existsSync('/proc/self/fd') }, async () => {
  const open = () => fs.readdirSync('/proc/self/fd').filter((fd) => { try { return fs.readlinkSync('/proc/self/fd/' + fd).endsWith('large.mp4') } catch { return false } }).length
  const large = path.join(root, 'large.mp4')
  fs.writeFileSync(large, Buffer.alloc(40_000_000)) // more than the socket buffers hold
  await new Promise((left) => {
    const req = http.get(origin + '/large.mp4', (res) => res.once('data', () => { assert.equal(open(), 1); req.destroy(); left() }))
    req.on('error', () => {})
  })
  for (let i = 0; open() && i < 50; i++) await new Promise((next) => setTimeout(next, 20))
  assert.equal(open(), 0)
})
