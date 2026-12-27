'use client'

// <Model3D> — a 3D model the reader turns in the page. Drag turns it, the wheel or a pinch zooms, a right drag (or
// two fingers) moves it, and the keys do the same; a button opens it full screen. A page can name views (buttons that
// fly the camera to a spot), parts (buttons that hide and show named nodes of the file — take the cover off to see
// inside) and labels (numbered points on the model, listed under it). The file is a glTF binary (.glb), Y up, in
// any unit: the view fits what the file holds. three.js r188 ships in ./vendor and loads on first use, with the
// model, when the viewer comes near the screen — so a shared page shows its model too, without a CDN.
// Props and live examples: projects/guide/models.mdx (/p/guide/models).
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../ui/index.jsx'
import styles from './model3d.module.css'

const cx = (...names) => names.filter(Boolean).join(' ')

// ---------------------------------------------------------------- three.js, loaded on first use
let threePromise = null
function loadThree() {
  if (typeof window === 'undefined') return Promise.reject(new Error('no browser'))
  if (!threePromise) threePromise = import('./vendor/three-0.188.0/three.moa.min.js').catch((error) => { threePromise = null; throw error })
  return threePromise
}

// ---------------------------------------------------------------- words (locale="en" | "ko")
const EN = {
  title: '3D model', loading: 'Loading the 3D model…',
  failed: (error) => `The 3D model could not load (${error}).`,
  stage: (title) => `${title}: 3D view`,
  keys: 'Drag to turn, scroll or pinch to zoom, right-drag or two fingers to move. Arrow keys turn, + and − zoom, 0 resets the view.',
  reset: 'Reset view', zoomIn: 'Zoom in', zoomOut: 'Zoom out', expand: 'Full screen', close: 'Close full screen (Esc)',
  dialog: (title) => `${title}, full screen`, views: 'Views', parts: 'Parts', labels: 'What the numbers on the model mark',
  show: (label) => `Show ${label}`, hide: (label) => `Hide ${label}`,
  wheel: 'Click the model, or hold Ctrl, to zoom with the wheel', marks: 'Labels on the model',
}
const KO = {
  title: '3D 모델', loading: '3D 모델을 불러오는 중입니다…',
  failed: (error) => `3D 모델을 불러오지 못했습니다(${error}).`,
  stage: (title) => `${title} 3D 보기`,
  keys: '끌어서 돌리고, 휠이나 두 손가락으로 확대하고, 오른쪽 버튼이나 두 손가락으로 옮깁니다. 화살표 키는 돌리기, + 와 − 는 확대와 축소, 0 은 처음 보기입니다.',
  reset: '처음 보기', zoomIn: '확대', zoomOut: '축소', expand: '크게 보기', close: '크게 보기 닫기 (Esc)',
  dialog: (title) => `${title} 크게 보기`, views: '보기', parts: '부품', labels: '모델 위 번호가 가리키는 곳',
  show: (label) => `${label} 보이기`, hide: (label) => `${label} 숨기기`,
  wheel: '모델을 한 번 누르거나 Ctrl 을 누른 채 휠을 돌리면 확대됩니다', marks: '모델 위 설명 점',
}

// ---------------------------------------------------------------- values
const DEG = Math.PI / 180
const FOV = 30 // degrees, vertical
const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
const num = (value, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : fallback)
const point = (value) => (Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(Number(n))) ? value.map(Number) : null)
const TONES = {
  accent: 'var(--color-accent-solid)', info: 'var(--color-info-text)', success: 'var(--color-success-text)',
  warning: 'var(--color-warning-text)', danger: 'var(--color-danger-text)', muted: 'var(--color-text-muted)',
}
const RATIO = /^\s*(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?\s*$/
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%/-]+\)|[a-z]+|var\(--[\w-]+\))$/i

function normalize(raw) {
  const ratio = RATIO.exec(String(raw.ratio ?? ''))
  const view = (v, i) => {
    if (!v || typeof v !== 'object') return null
    return { label: String(v.label ?? `${i + 1}`), az: num(v.az, null), el: num(v.el, null), span: num(v.span, null) > 0 ? Number(v.span) : null, at: point(v.at) }
  }
  return {
    locale: raw.locale === 'ko' ? 'ko' : 'en',
    src: typeof raw.src === 'string' ? raw.src : '',
    title: raw.title ? String(raw.title) : '', alt: raw.alt ? String(raw.alt) : '',
    ratio: ratio ? `${ratio[1]} / ${ratio[2] || 1}` : '4 / 3',
    up: raw.up === 'z' ? 'z' : 'y',
    az: num(raw.az, 30), el: clamp(num(raw.el, 15), -89, 89),
    views: (Array.isArray(raw.views) ? raw.views : []).map(view).filter(Boolean),
    labels: (Array.isArray(raw.labels) ? raw.labels : []).filter((l) => l && point(l.at)).map((l) => ({
      title: String(l.title ?? ''), sub: l.sub ? String(l.sub) : '', at: point(l.at), tone: TONES[l.tone] ? l.tone : '', node: l.node ? String(l.node) : '', view: view(l.view, 0),
    })),
    parts: (Array.isArray(raw.parts) ? raw.parts : []).filter((p) => p && p.label).map((p) => ({
      label: String(p.label), nodes: (Array.isArray(p.nodes) ? p.nodes : [p.node ?? p.nodes]).filter(Boolean).map(String), hidden: !!p.hidden,
    })).filter((p) => p.nodes.length),
    autoRotate: !!raw.autoRotate,
    poster: typeof raw.poster === 'string' ? raw.poster : '',
    background: raw.background && SAFE_COLOR.test(String(raw.background).trim()) ? String(raw.background).trim() : '',
    exposure: clamp(num(raw.exposure, 1), 0.2, 3),
  }
}

// ---------------------------------------------------------------- the engine: one renderer, one camera on an orbit
// Coordinates are glTF's: Y up, the front of a model towards +Z. The camera sits at the target plus `dist` along
// (sin az · cos el, sin el, cos az · cos el): az 0 looks at the front, a positive az from the right, el from above.
function createEngine(THREE, canvas, opts) {
  const { Vector3 } = THREE
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'default' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = opts.exposure
  const scene = new THREE.Scene()
  // Reflections for metals without an image file: a small lit room, blurred into an environment map.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new THREE.RoomEnvironment()
  const environment = pmrem.fromScene(room, 0.04)
  scene.environment = environment.texture
  scene.environmentIntensity = 0.8
  room.traverse((node) => { if (node.geometry) node.geometry.dispose(); if (node.material) node.material.dispose() })
  pmrem.dispose()
  // A headlight up and to the left of the camera gives the forms a lit side wherever the reader turns them.
  const light = new THREE.DirectionalLight(0xffffff, 1.6)
  scene.add(light, light.target)
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1000)
  const root = new THREE.Group()
  scene.add(root)

  const tanHalf = Math.tan((FOV * DEG) / 2)
  const state = { az: opts.az * DEG, el: opts.el * DEG, dist: 10, target: new Vector3() }
  let size = { w: 1, h: 1 }
  let model = null
  let bounds = { center: new Vector3(), corners: [], radius: 1 }
  let home = null // what Reset returns to, and what a resize refits while the reader has not moved the view
  let touched = false
  let tween = null
  let spin = opts.autoRotate && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  let glide = null // { az, el } per millisecond, fading after a drag
  let frame = 0
  let dirty = true
  let last = 0
  let dead = false
  let labels = []
  let occluded = []
  let settle = 0
  const ray = new THREE.Raycaster()
  const v1 = new Vector3()
  const v2 = new Vector3()

  const axes = (az, el) => {
    const dir = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    const right = new Vector3(Math.cos(az), 0, -Math.sin(az))
    return { dir, right, up: new Vector3().crossVectors(dir, right) }
  }
  // The distance at which the whole model fits the view from a direction, with a little air around it.
  const fitDistance = (az, el, target) => {
    const { dir, right, up } = axes(az, el)
    const aspect = size.w / size.h
    let dist = 0
    for (const corner of bounds.corners) {
      v1.copy(corner).sub(target)
      const depth = v1.dot(dir)
      dist = Math.max(dist, depth + (1.1 * Math.abs(v1.dot(up))) / tanHalf, depth + (1.1 * Math.abs(v1.dot(right))) / (tanHalf * aspect))
    }
    return dist || bounds.radius * 3
  }
  const resolve = (view) => {
    const az = (view.az ?? opts.az) * DEG
    const el = clamp(view.el ?? opts.el, -89, 89) * DEG
    const target = view.at ? toWorld(view.at) : bounds.center.clone()
    const dist = view.span ? view.span / 2 / tanHalf : fitDistance(az, el, target)
    return { az, el, dist, target }
  }
  const toWorld = (at) => { const p = new Vector3(at[0], at[1], at[2]); return model ? model.localToWorld(p) : p }
  const limits = () => ({ min: bounds.radius * 0.02, max: Math.max(bounds.radius * 12, state.dist) })

  const place = () => {
    const { dir, right, up } = axes(state.az, state.el)
    camera.position.copy(state.target).addScaledVector(dir, state.dist)
    camera.up.set(0, 1, 0)
    camera.lookAt(state.target)
    camera.near = Math.max(state.dist * 0.02, bounds.radius * 0.0005)
    camera.far = state.dist + bounds.radius * 6
    camera.aspect = size.w / size.h
    camera.updateProjectionMatrix()
    light.position.copy(camera.position).addScaledVector(right, -0.6 * state.dist).addScaledVector(up, 0.9 * state.dist)
    light.target.position.copy(state.target)
  }
  const visibleMeshes = () => {
    const out = []
    const walk = (node) => {
      if (!node.visible) return
      if (node.isMesh && !(node.material && node.material.transparent)) out.push(node)
      for (const child of node.children) walk(child)
    }
    walk(root)
    return out
  }
  const nameOf = (node) => (node.userData && node.userData.name) || node.name
  const found = new Map()
  const find = (name) => {
    if (!found.has(name)) { let hit = null; root.traverse((node) => { if (!hit && node !== root && (nameOf(node) === name || node.name === name)) hit = node }); found.set(name, hit) }
    return found.get(name)
  }
  const shown = (node) => { for (let n = node; n; n = n.parent) if (!n.visible) return false; return true }
  const report = (checkBehind) => {
    if (!opts.onFrame || !labels.length) return
    if (checkBehind) {
      // A label on the far side of the model is dimmed. Rays are cast only once the view has come to rest.
      const meshes = visibleMeshes()
      occluded = labels.map((label) => {
        const p = toWorld(label.at)
        const gap = p.distanceTo(camera.position)
        ray.set(camera.position, v1.copy(p).sub(camera.position).normalize())
        ray.far = gap
        const hit = ray.intersectObjects(meshes, false)[0]
        return !!hit && hit.distance < gap - bounds.radius * 0.012
      })
    }
    opts.onFrame(labels.map((label, i) => {
      const p = toWorld(label.at).project(camera)
      const node = label.node ? find(label.node) : null
      return { x: (p.x * 0.5 + 0.5) * size.w, y: (-p.y * 0.5 + 0.5) * size.h, off: p.z > 1 || p.z < -1 || (!!node && !shown(node)), behind: !!occluded[i] }
    }))
  }
  const draw = () => {
    place()
    renderer.render(scene, camera)
    report(false)
  }
  const invalidate = () => { dirty = true; if (!frame && !dead) frame = requestAnimationFrame(tick) }
  function tick(now) {
    frame = 0
    if (dead) return
    const dt = last ? Math.min(64, now - last) : 16
    last = now
    let moving = false
    if (tween) {
      const k = Math.min(1, (now - tween.start) / tween.ms)
      const e = 1 - Math.pow(1 - k, 3)
      state.az = tween.from.az + (tween.to.az - tween.from.az) * e
      state.el = tween.from.el + (tween.to.el - tween.from.el) * e
      state.dist = tween.from.dist + (tween.to.dist - tween.from.dist) * e
      state.target.lerpVectors(tween.from.target, tween.to.target, e)
      if (k >= 1) tween = null
      dirty = moving = true
    } else if (glide) {
      state.az += glide.az * dt
      state.el = clamp(state.el + glide.el * dt, -89 * DEG, 89 * DEG)
      const fade = Math.pow(0.9, dt / 16)
      glide.az *= fade
      glide.el *= fade
      if (Math.abs(glide.az) + Math.abs(glide.el) < 0.00002) glide = null
      dirty = moving = true
    } else if (spin && opts.isVisible()) {
      state.az += 0.00025 * dt
      dirty = moving = true
    }
    if (dirty) { dirty = false; draw() }
    clearTimeout(settle)
    if (moving) frame = requestAnimationFrame(tick)
    else {
      last = 0
      if (labels.length) settle = setTimeout(() => { if (!dead) report(true) }, 140)
    }
  }
  const onLost = (e) => e.preventDefault()
  const onRestored = () => invalidate()
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)
  const stop = () => { tween = null; glide = null; spin = false }
  const touch = () => { touched = true; stop() }

  const api = {
    get busy() { return !!(tween || glide) },
    async load(src) {
      const gltf = await new THREE.GLTFLoader().loadAsync(src)
      if (dead) return
      model = gltf.scene || (gltf.scenes && gltf.scenes[0])
      if (!model) throw new Error('empty file')
      if (opts.up === 'z') model.rotation.x = -Math.PI / 2
      root.add(model)
      found.clear()
      root.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(root)
      if (box.isEmpty()) throw new Error('empty model')
      bounds.center = box.getCenter(new Vector3())
      bounds.radius = box.getSize(new Vector3()).length() / 2 || 1
      bounds.corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z))
      home = opts.home || {}
      Object.assign(state, resolve(home))
      touched = false
      invalidate()
    },
    resize(w, h) {
      if (w < 2 || h < 2) return
      size = { w, h }
      renderer.setSize(w, h, false)
      if (model && !touched && !tween && home) Object.assign(state, resolve(home)) // still on a named view: fit it to the new shape
      dirty = true
      if (model) { cancelAnimationFrame(frame); frame = 0; tick(performance.now()) } else invalidate()
    },
    // A named view, or Reset: fly there (or jump, for readers who asked for less motion).
    go(view, jump) {
      if (!model) return
      home = view || opts.home || {}
      const to = resolve(home)
      // Take the short way round.
      const turn = Math.round((state.az - to.az) / (2 * Math.PI))
      to.az += turn * 2 * Math.PI
      stop()
      touched = false
      const still = jump || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      if (still) Object.assign(state, to)
      else tween = { from: { az: state.az, el: state.el, dist: state.dist, target: state.target.clone() }, to, start: performance.now(), ms: 520 }
      invalidate()
    },
    rotate(dAz, dEl, fling) {
      touch()
      state.az += dAz
      state.el = clamp(state.el + dEl, -89 * DEG, 89 * DEG)
      if (fling) glide = fling
      invalidate()
    },
    zoom(factor) {
      touch()
      const { min, max } = limits()
      state.dist = clamp(state.dist * factor, min, max)
      invalidate()
    },
    // Move the view by screen pixels, so the point under the pointer follows it.
    pan(dx, dy) {
      touch()
      const { right, up } = axes(state.az, state.el)
      const unit = (2 * state.dist * tanHalf) / size.h
      state.target.addScaledVector(right, -dx * unit).addScaledVector(up, dy * unit)
      invalidate()
    },
    fling(az, el) { if (!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) { glide = { az, el }; invalidate() } },
    hold() { stop() },
    setLabels(next) { labels = next; occluded = []; invalidate() },
    // Nodes are found by the name the file gave them (three.js keeps it in userData when it has to rewrite it).
    setHidden(names) {
      const hidden = new Set(names)
      root.traverse((node) => {
        const name = nameOf(node)
        if (node !== root && node !== model && name) node.visible = !hidden.has(name) && !hidden.has(node.name)
      })
      occluded = []
      invalidate()
    },
    view() { return { az: state.az / DEG, el: state.el / DEG, span: state.dist * 2 * tanHalf, at: state.target.toArray() } },
    dispose() {
      dead = true
      cancelAnimationFrame(frame)
      clearTimeout(settle)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      root.traverse((node) => {
        if (node.geometry) node.geometry.dispose()
        for (const material of [].concat(node.material || [])) {
          for (const value of Object.values(material)) if (value && value.isTexture) value.dispose()
          material.dispose()
        }
      })
      environment.dispose()
      renderer.dispose()
      try { renderer.forceContextLoss() } catch (e) { /* the context is already gone */ }
    },
  }
  return api
}

// ---------------------------------------------------------------- pointer, wheel and keys → the engine
// One finger or the left button turns; two fingers pinch and move; the right button, the middle one or Shift moves.
// Inline, a touch that starts up or down scrolls the page (touch-action: pan-y) and the wheel scrolls it too until
// the reader has clicked the model or holds Ctrl — the page must stay easy to scroll past a tall model. A gesture
// may start on a numbered point: only a press that does not move picks the point.
function useControls({ canvasRef, engineRef, expanded, ready, onWheelBlocked }) {
  const active = useRef(false)
  const dragged = useRef(false) // the last gesture moved: the click that ends it is not a click on a numbered point
  const live = useRef({})
  live.current = { expanded, onWheelBlocked }
  useEffect(() => {
    const canvas = canvasRef.current
    const stage = canvas && canvas.parentNode
    if (!canvas || !stage || !ready) return
    const pointers = new Map()
    let pinch = null
    let trail = []
    let travel = 0
    const engine = () => engineRef.current
    const onMove = (e) => {
      const g = engine()
      const p = pointers.get(e.pointerId)
      if (!g || !p) return
      const dx = e.clientX - p.x
      const dy = e.clientY - p.y
      p.x = e.clientX
      p.y = e.clientY
      travel += Math.abs(dx) + Math.abs(dy)
      if (travel > 5) dragged.current = true
      if (pointers.size >= 2 && pinch) {
        const [a, b] = [...pointers.values()]
        const gap = Math.hypot(a.x - b.x, a.y - b.y) || 1
        const x = (a.x + b.x) / 2
        const y = (a.y + b.y) / 2
        g.zoom(pinch.gap / gap)
        g.pan(x - pinch.x, y - pinch.y)
        pinch = { gap, x, y }
        return
      }
      if (p.pan) { g.pan(dx, dy); return }
      const k = Math.PI / Math.max(240, canvas.clientWidth)
      g.rotate(-dx * k, dy * k)
      const now = performance.now()
      trail.push({ t: now, az: -dx * k, el: dy * k })
      while (trail.length && now - trail[0].t > 90) trail.shift()
    }
    const onUp = (e) => {
      const p = pointers.get(e.pointerId)
      if (!p) return
      pointers.delete(e.pointerId)
      if (pointers.size < 2) pinch = null
      if (!pointers.size) follow(false)
      const g = engine()
      if (!g || p.pan || pointers.size || e.type === 'pointercancel') return
      // Let go while moving: the model keeps turning for a moment.
      const now = performance.now()
      const recent = trail.filter((s) => now - s.t < 90)
      if (recent.length > 1) {
        const ms = Math.max(16, now - recent[0].t)
        const az = recent.reduce((sum, s) => sum + s.az, 0) / ms
        const el = recent.reduce((sum, s) => sum + s.el, 0) / ms
        if (Math.abs(az) + Math.abs(el) > 0.0004) g.fling(az, el)
      }
    }
    let following = false
    const follow = (on) => {
      if (on === following) return
      following = on
      const act = on ? 'addEventListener' : 'removeEventListener'
      window[act]('pointermove', onMove)
      window[act]('pointerup', onUp)
      window[act]('pointercancel', onUp)
    }
    const onDown = (e) => {
      const g = engine()
      if (!g || (e.target.closest && e.target.closest('[data-m3d="tools"]'))) return
      active.current = true
      if (!pointers.size) { travel = 0; dragged.current = false }
      g.hold()
      if (document.activeElement !== canvas) canvas.focus({ preventScroll: true })
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey })
      trail = []
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        pinch = { gap: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      }
      follow(true)
    }
    const onWheel = (e) => {
      const g = engine()
      if (!g) return
      if (!live.current.expanded && !active.current && !e.ctrlKey && !e.metaKey) { live.current.onWheelBlocked(); return }
      e.preventDefault()
      const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      g.zoom(Math.exp(clamp(step, -240, 240) * (e.ctrlKey ? 0.008 : 0.0016)))
    }
    const onMenu = (e) => e.preventDefault()
    const onDouble = (e) => { const g = engine(); if (g && e.target === canvas) g.go(null) }
    const onOutside = (e) => { if (!stage.contains(e.target)) active.current = false }
    stage.addEventListener('pointerdown', onDown)
    stage.addEventListener('wheel', onWheel, { passive: false })
    stage.addEventListener('contextmenu', onMenu)
    stage.addEventListener('dblclick', onDouble)
    document.addEventListener('pointerdown', onOutside, true)
    return () => {
      follow(false)
      stage.removeEventListener('pointerdown', onDown)
      stage.removeEventListener('wheel', onWheel)
      stage.removeEventListener('contextmenu', onMenu)
      stage.removeEventListener('dblclick', onDouble)
      document.removeEventListener('pointerdown', onOutside, true)
    }
  }, [canvasRef, engineRef, ready])
  const onKeyDown = useCallback((e) => {
    const g = engineRef.current
    if (!g || e.altKey || e.ctrlKey || e.metaKey) return
    const turn = 10 * DEG
    const map = {
      ArrowLeft: () => g.rotate(-turn, 0), ArrowRight: () => g.rotate(turn, 0), ArrowUp: () => g.rotate(0, turn), ArrowDown: () => g.rotate(0, -turn),
      '+': () => g.zoom(1 / 1.2), '=': () => g.zoom(1 / 1.2), '-': () => g.zoom(1.2), _: () => g.zoom(1.2), 0: () => g.go(null), Home: () => g.go(null),
    }
    const act = map[e.key]
    if (!act) return
    e.preventDefault()
    active.current = true
    act()
  }, [engineRef])
  return { onKeyDown, dragged }
}

// ---------------------------------------------------------------- the buttons above the model
function Chips({ cfg, T, viewAt, onView, hidden, onPart, className }) {
  if (!cfg.views.length && !cfg.parts.length) return null
  return (
    <div className={cx(styles.bar, className)}>
      {cfg.views.length > 0 && <div className={styles.set} role="group" aria-label={T.views}>
        {cfg.views.map((view, i) => (
          <button key={`v${i}`} type="button" className={cx(styles.chip, viewAt === i && styles.chipOn)} aria-pressed={viewAt === i} onClick={() => onView(i)} data-m3d="view">{view.label}</button>
        ))}
      </div>}
      {cfg.parts.length > 0 && <div className={styles.set} role="group" aria-label={T.parts}>
        {cfg.parts.map((part, i) => {
          const off = hidden.has(i)
          return (
            <button key={`p${i}`} type="button" className={cx(styles.chip, styles.part, off && styles.partOff)} aria-pressed={!off} aria-label={off ? T.show(part.label) : T.hide(part.label)}
              onClick={() => onPart(i)} data-m3d="part"><span className={styles.dot} aria-hidden="true" />{part.label}</button>
          )
        })}
      </div>}
    </div>
  )
}

// ---------------------------------------------------------------- the component
export function Model3D(props) {
  const sig = JSON.stringify([props.src, props.title, props.cap && typeof props.cap === 'string' ? props.cap : !!props.cap, props.alt, props.ratio, props.up, props.az, props.el, props.views, props.labels, props.parts,
    props.autoRotate, props.poster, props.background, props.exposure, props.locale])
  const cfg = useMemo(() => normalize(props), [sig]) // eslint-disable-line react-hooks/exhaustive-deps
  const T = cfg.locale === 'ko' ? KO : EN
  const title = cfg.title || T.title
  const hintId = useId()

  const rootRef = useRef(null)
  const inlineRef = useRef(null)
  const dialogSlotRef = useRef(null)
  const dialogRef = useRef(null)
  const expandRef = useRef(null)
  const canvasRef = useRef(null)
  const engineRef = useRef(null)
  const markerRefs = useRef([])
  const seenRef = useRef(false)
  // The canvas lives in one element that moves between the page and the full-screen dialog, so the model, the view
  // and the WebGL context stay as they are when the reader opens and closes it.
  const [host] = useState(() => (typeof document === 'undefined' ? null : Object.assign(document.createElement('div'), { className: styles.host })))
  const [near, setNear] = useState(false)
  const [status, setStatus] = useState('idle') // idle · loading · ready · error
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [viewAt, setViewAt] = useState(cfg.views.length ? 0 : -1)
  const [hidden, setHidden] = useState(() => new Set(cfg.parts.map((p, i) => (p.hidden ? i : -1)).filter((i) => i >= 0)))
  const [pick, setPick] = useState(-1)
  const [tip, setTip] = useState('')
  const [marks, setMarks] = useState(true)

  useLayoutEffect(() => {
    if (!host) return
    const slot = expanded ? dialogSlotRef.current : inlineRef.current
    if (slot && host.parentNode !== slot) slot.appendChild(host)
    host.dataset.expanded = expanded ? '1' : ''
  }, [host, expanded])

  // Start when the viewer comes near the screen: a page of many models does not open them all at once.
  useEffect(() => {
    const node = rootRef.current
    if (!node || near) return
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const io = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setNear(true) }, { rootMargin: '300px' })
    io.observe(node)
    return () => io.disconnect()
  }, [near])
  useEffect(() => {
    const node = rootRef.current
    if (!node || typeof IntersectionObserver === 'undefined') { seenRef.current = true; return }
    const io = new IntersectionObserver((entries) => { seenRef.current = entries.some((entry) => entry.isIntersecting) })
    io.observe(node)
    return () => io.disconnect()
  }, [])

  const homeView = cfg.views[0] || null
  const live = useRef({})
  live.current = { cfg, hidden }
  useEffect(() => {
    if (!near || !host || !cfg.src) { if (near && !cfg.src) { setStatus('error'); setError('no src') } return }
    let off = false
    let engine = null
    setStatus('loading')
    setError('')
    loadThree().then((THREE) => {
      if (off) return null
      engine = createEngine(THREE, canvasRef.current, {
        az: cfg.az, el: cfg.el, up: cfg.up, exposure: cfg.exposure, autoRotate: cfg.autoRotate, home: homeView,
        isVisible: () => seenRef.current || !!host.dataset.expanded,
        onFrame: (points) => {
          points.forEach((p, i) => {
            const el = markerRefs.current[i]
            if (!el) return
            el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`
            el.toggleAttribute('data-off', p.off)
            el.toggleAttribute('data-behind', p.behind)
          })
        },
      })
      engineRef.current = engine
      const box = host.getBoundingClientRect()
      engine.resize(Math.round(box.width), Math.round(box.height))
      return engine.load(cfg.src)
    }).then(() => {
      if (off || !engine) return
      const now = live.current
      engine.setLabels(now.cfg.labels)
      engine.setHidden(now.cfg.parts.filter((p, i) => now.hidden.has(i)).flatMap((p) => p.nodes))
      setStatus('ready')
    }).catch((reason) => {
      if (off) return
      setStatus('error')
      setError(String((reason && reason.message) || reason || 'error').replace(/^THREE\.\w+:\s*/, '').slice(0, 160))
    })
    return () => {
      off = true
      if (engineRef.current === engine) engineRef.current = null
      if (engine) engine.dispose()
    }
  }, [near, host, cfg.src, cfg.up, cfg.az, cfg.el, cfg.exposure, cfg.autoRotate, JSON.stringify(homeView)]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (status === 'ready' && engineRef.current) engineRef.current.setLabels(marks ? cfg.labels : []) }, [status, cfg.labels, marks])
  useEffect(() => {
    if (status === 'ready' && engineRef.current) engineRef.current.setHidden(cfg.parts.filter((p, i) => hidden.has(i)).flatMap((p) => p.nodes))
  }, [status, cfg.parts, hidden])

  useEffect(() => {
    if (!host || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const box = host.getBoundingClientRect()
      if (engineRef.current) engineRef.current.resize(Math.round(box.width), Math.round(box.height))
    })
    ro.observe(host)
    return () => ro.disconnect()
  }, [host])

  const tipTimer = useRef(0)
  const flash = useCallback((text) => { setTip(text); clearTimeout(tipTimer.current); tipTimer.current = setTimeout(() => setTip(''), 2200) }, [])
  useEffect(() => () => clearTimeout(tipTimer.current), [])
  const { onKeyDown, dragged } = useControls({ canvasRef, engineRef, expanded, ready: status === 'ready', onWheelBlocked: () => flash(T.wheel) })

  const goView = (i) => { setViewAt(i); setPick(-1); if (engineRef.current) engineRef.current.go(cfg.views[i] || null) }
  const reset = () => { setViewAt(cfg.views.length ? 0 : -1); setPick(-1); if (engineRef.current) engineRef.current.go(homeView) }
  const togglePart = (i) => setHidden((old) => { const next = new Set(old); if (next.has(i)) next.delete(i); else next.add(i); return next })
  const choose = (i) => {
    const next = pick === i ? -1 : i
    setPick(next)
    const label = cfg.labels[next]
    if (label && label.view && engineRef.current) { setViewAt(-1); engineRef.current.go(label.view) }
  }

  // Full screen is a native modal dialog: the browser's top layer, above any page z-index, with the page inert behind.
  const attach = useCallback((node) => {
    dialogRef.current = node
    if (node && !node.open && typeof node.showModal === 'function') {
      try { node.showModal() } catch (e) { node.setAttribute('open', '') }
    }
  }, [])
  useEffect(() => {
    if (!expanded) return
    const html = document.documentElement
    const body = document.body
    const before = [html.style.overflow, body.style.overflow]
    html.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    const dialog = dialogRef.current
    const onCancel = (e) => { e.preventDefault(); setExpanded(false) }
    if (dialog) {
      dialog.addEventListener('cancel', onCancel)
      const close = dialog.querySelector('[data-m3d="close"]')
      if (close) close.focus({ preventScroll: true })
    }
    const opener = expandRef.current
    return () => {
      if (dialog) dialog.removeEventListener('cancel', onCancel)
      html.style.overflow = before[0]
      body.style.overflow = before[1]
      setTimeout(() => { const back = expandRef.current || opener; if (back && back.isConnected) back.focus({ preventScroll: true }) }, 0)
    }
  }, [expanded])

  const chips = (className) => <Chips cfg={cfg} T={T} viewAt={viewAt} onView={goView} hidden={hidden} onPart={togglePart} className={className} />
  const stage = host && createPortal(
    <>
      {cfg.poster && <img className={cx(styles.poster, status === 'ready' && styles.posterIdle)} src={cfg.poster} alt="" />}
      <canvas ref={canvasRef} className={styles.canvas} tabIndex={0} role="img" aria-label={cfg.alt || T.stage(title)} aria-describedby={hintId}
        onKeyDown={onKeyDown} data-m3d="canvas" data-ready={status === 'ready' ? '' : undefined} />
      {status === 'ready' && marks && cfg.labels.length > 0 && <div className={styles.markers} aria-hidden="true">
        {cfg.labels.map((label, i) => (
          <button key={i} type="button" tabIndex={-1} ref={(node) => { markerRefs.current[i] = node }} className={cx(styles.marker, pick === i && styles.markerOn)}
            style={label.tone ? { '--m3d-tone': TONES[label.tone] } : undefined} data-off="" onMouseDown={(e) => e.preventDefault()} onClick={() => { if (!dragged.current) choose(i) }} data-m3d="marker">
            {i + 1}
            {pick === i && <span className={styles.bubble}><b>{label.title}</b>{label.sub && <span>{label.sub}</span>}</span>}
          </button>
        ))}
      </div>}
      {status === 'ready' && <div className={styles.tools} data-m3d="tools">
        <button type="button" className={styles.tool} onClick={() => engineRef.current && engineRef.current.zoom(1 / 1.25)} aria-label={T.zoomIn} title={T.zoomIn} data-m3d="zoom-in"><span aria-hidden="true">+</span></button>
        <button type="button" className={styles.tool} onClick={() => engineRef.current && engineRef.current.zoom(1.25)} aria-label={T.zoomOut} title={T.zoomOut} data-m3d="zoom-out"><span aria-hidden="true">−</span></button>
        <button type="button" className={styles.tool} onClick={reset} aria-label={T.reset} title={T.reset} data-m3d="reset"><Icon name="reset" size={17} /></button>
        {cfg.labels.length > 0 && <button type="button" className={cx(styles.tool, !marks && styles.toolOff)} onClick={() => { setMarks((on) => !on); setPick(-1) }} aria-pressed={marks} aria-label={T.marks} title={T.marks} data-m3d="marks"><Icon name="pin" size={17} /></button>}
        {!expanded && <button type="button" ref={expandRef} className={styles.tool} onClick={() => setExpanded(true)} aria-label={T.expand} title={T.expand} data-m3d="expand"><Icon name="maximize" size={17} /></button>}
      </div>}
      {status === 'loading' && <div className={styles.note} role="status">{T.loading}</div>}
      {status === 'error' && <div className={cx(styles.note, styles.noteError)} role="alert" data-m3d="error">{T.failed(error)}</div>}
      {status === 'ready' && tip && <div className={styles.tip} role="status">{tip}</div>}
    </>, host)

  return (
    <figure ref={rootRef} className={styles.root} data-m3d="root" data-status={status} data-poster={cfg.poster ? '' : undefined}>
      {chips()}
      <div ref={inlineRef} className={styles.slot} style={{ '--m3d-ratio': cfg.ratio, ...(cfg.background ? { '--m3d-bg': cfg.background } : null) }} role="group" aria-label={title} />
      {stage}
      <p id={hintId} className={styles.srOnly}>{T.keys}</p>
      {cfg.labels.length > 0 && <ol className={styles.legend} aria-label={T.labels}>
        {cfg.labels.map((label, i) => (
          <li key={i} className={styles.legendItem}>
            <button type="button" className={cx(styles.legendRow, pick === i && styles.legendOn)} aria-pressed={pick === i} onClick={() => choose(i)} data-m3d="label"
              style={label.tone ? { '--m3d-tone': TONES[label.tone] } : undefined}>
              <span className={styles.badge} aria-hidden="true">{i + 1}</span>
              <span className={styles.legendText}><b>{label.title}</b>{label.sub && <span>{label.sub}</span>}</span>
            </button>
          </li>
        ))}
      </ol>}
      {props.cap && <figcaption className={styles.caption}>{props.cap}</figcaption>}
      {expanded && typeof document !== 'undefined' && createPortal(
        <dialog ref={attach} className={styles.x} aria-label={T.dialog(title)} data-m3d="dialog">
          <div className={styles.xTop}>
            <div className={styles.xName}>{title}</div>
            {chips(styles.xBar)}
            <button type="button" className={styles.xClose} onClick={() => setExpanded(false)} aria-label={T.close} title={T.close} data-m3d="close"><Icon name="x" size={20} /></button>
          </div>
          <div ref={dialogSlotRef} className={styles.xSlot} style={cfg.background ? { '--m3d-bg': cfg.background } : undefined} />
        </dialog>, document.body)}
    </figure>
  )
}

export default Model3D
