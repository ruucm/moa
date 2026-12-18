'use client'

// <PlaceMap> — places on a map. Every place is a pin (a label, or a price tag) on OpenStreetMap; pins
// that would overlap merge into a numbered bubble. Filter chips above the map narrow the pins and the
// card list under it together, the list sorts, and a pin or a card opens a full-screen view: the map on
// one side, the place's photos and details on the other. Listings, restaurants, a trip — the page
// supplies the places, the legend, the filters and the sorts as data; nothing here knows the domain.
// Leaflet 1.9.4 ships in ./vendor and loads on first use, so a shared page shows its map too.
// Props and live examples: projects/guide/maps.mdx (/p/guide/maps).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import styles from './map.module.css'

const cx = (...names) => names.filter(Boolean).join(' ')

// ---------------------------------------------------------------- Leaflet, loaded on first use
let leafletPromise = null
function loadLeaflet() {
  if (typeof window === 'undefined') return Promise.reject(new Error('no browser'))
  if (!leafletPromise) {
    leafletPromise = Promise.all([
      import('./vendor/leaflet-1.9.4/leaflet-src.esm.js'),
      import('./vendor/leaflet-1.9.4/leaflet.css.js'),
    ]).then(([L, css]) => {
      if (!document.querySelector('style[data-moa-leaflet]')) {
        const tag = document.createElement('style')
        tag.setAttribute('data-moa-leaflet', '1.9.4')
        tag.textContent = css.default
        // First in <head>: the component's own rules come later with the same specificity and win.
        document.head.insertBefore(tag, document.head.firstChild)
      }
      return L
    }).catch((error) => { leafletPromise = null; throw error })
  }
  return leafletPromise
}

// ---------------------------------------------------------------- values
const OSM = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  maxZoom: 19,
}
// Legend entries and badges name a tone; the tones are the design tokens, so text on them stays readable.
const TONES = {
  accent: 'var(--color-accent-solid)', info: 'var(--color-info-text)', success: 'var(--color-success-text)',
  warning: 'var(--color-warning-text)', danger: 'var(--color-danger-text)', muted: 'var(--color-text-muted)',
  neutral: 'var(--color-text-primary)',
}
// A colour from the data goes into an HTML string for Leaflet, so only plain colour values pass.
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%/-]+\)|[a-z]+)$/i
const safeColor = (value) => (value && SAFE_COLOR.test(String(value).trim()) ? String(value).trim() : null)
const toneColor = (tone, item) => (tone === 'group' && item ? item._color : TONES[tone] || safeColor(tone) || TONES.neutral)
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const hasLoc = (x) => Number.isFinite(x.lat) && Number.isFinite(x.lon)
const shorten = (text, max) => { const s = String(text ?? ''); return s.length > max ? s.slice(0, max - 1) + '…' : s }
const filled = (value) => value != null && value !== '' && !(Array.isArray(value) && !value.length)

// Dates come as 'YYYYMMDD' or 'YYYY-MM-DD'; days are counted from today, so a page written last week
// still says D-3 and greys out what has passed.
function toDate(value) {
  const m = String(value ?? '').trim().match(/^(\d{4})-?(\d{2})-?(\d{2})/)
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null
}
function daysUntil(value) {
  const date = toDate(value)
  if (!date) return null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((date - today) / 864e5)
}

function formatValue(value, format, locale) {
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value ?? '')
  if (format === 'won' && locale === 'ko') {
    if (n >= 1e8) { const e = n / 1e8; return e.toFixed(e >= 10 ? 1 : 2).replace(/0+$/, '').replace(/\.$/, '') + '억' }
    if (n >= 1e4) return Math.round(n / 1e4).toLocaleString('ko-KR') + '만'
    return n.toLocaleString('ko-KR') + '원'
  }
  if (format === 'won') return '₩' + new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
  if (format === 'compact') return new Intl.NumberFormat(locale === 'ko' ? 'ko-KR' : 'en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
  if (format === 'number') return n.toLocaleString(locale === 'ko' ? 'ko-KR' : 'en')
  return String(value)
}

// ---------------------------------------------------------------- words (locale="en" | "ko")
const EN = {
  title: 'Map', countLabel: 'Places', loading: 'Loading the map…',
  failed: (error) => `The map could not load (${error}). The list below still opens every place.`,
  region: (title) => `${title}: map`, expand: 'Full screen', dialog: (title) => `${title}, full screen`, close: 'Close full screen (Esc)',
  filters: 'Filters', toolbar: 'Filter places', allFilters: 'All filters', filterOf: (label) => `${label} filter`,
  reset: 'Reset', clear: 'Clear', clearThis: 'Clear this filter', resetAll: 'Reset all',
  more: (first, rest) => `${first} +${rest}`, search: 'Search', searchLabel: 'Search by name or address', sort: 'Sort',
  pick: 'Pick a pin or a card', empty: 'Nothing matches these filters.', resetFilters: 'Reset filters',
  noPhoto: 'No photos', prev: 'Previous photo', next: 'Next photo', photoCount: (n) => `${n}`,
  photos: (n) => `${n} photo${n === 1 ? '' : 's'} · click a photo for full screen, ← → to step`,
  zoomClose: 'Close the photo', zoomLabel: (title) => `${title}, photo`,
  several: 'Several (click to zoom in)', muted: 'Past', today: 'Today', past: 'Past', jump: 'Show on this page',
  hint: 'Chips above filter the map and the list together: any value within a chip, every chip at once. A pin or a card opens the full-screen view, and Esc closes it. A numbered bubble zooms into its places; click this map once before zooming it with the mouse wheel.',
  updated: (when) => `Data as of ${when}.`, list: 'Places',
}
const KO = {
  title: '지도', countLabel: '장소', loading: '지도를 불러오는 중입니다…',
  failed: (error) => `지도를 불러오지 못했습니다(${error}). 아래 목록을 누르면 사진과 정보는 볼 수 있습니다.`,
  region: (title) => `${title} 지도`, expand: '크게 보기', dialog: (title) => `${title} 크게 보기`, close: '크게 보기 닫기 (Esc)',
  filters: '필터', toolbar: '필터', allFilters: '전체 필터', filterOf: (label) => `${label} 필터`,
  reset: '초기화', clear: '지우기', clearThis: '이 칸 지우기', resetAll: '전체 초기화',
  more: (first, rest) => `${first} 외 ${rest}`, search: '찾기', searchLabel: '이름이나 주소로 찾기', sort: '정렬',
  pick: '지도 표시나 카드를 누르세요', empty: '조건에 맞는 곳이 없습니다.', resetFilters: '필터 초기화',
  noPhoto: '사진 없음', prev: '이전 사진', next: '다음 사진', photoCount: (n) => `${n}장`,
  photos: (n) => `사진 ${n}장 · 사진을 누르면 화면 가득, ← → 로 넘깁니다`,
  zoomClose: '사진 크게 보기 닫기', zoomLabel: (title) => `${title} 사진 크게 보기`,
  several: '여러 곳(누르면 확대)', muted: '지난 것', today: '오늘', past: '지남', jump: '페이지에서 보기',
  hint: '위 칩으로 고르면 지도와 목록이 바로 바뀝니다(같은 칩 안은 또는, 칩끼리는 그리고). 표시나 카드를 누르면 화면 전체로 크게 열리고 Esc 로 닫습니다. 숫자가 든 묶음 표시는 누르면 그 자리로 확대되고, 이 작은 지도는 한 번 누른 뒤에 마우스 휠로 확대 · 축소합니다.',
  updated: (when) => `자료 ${when}.`, list: '목록',
}
function makeWords(locale, unit, countLabel) {
  const ko = locale === 'ko'
  const base = ko ? KO : EN
  const n = ko ? (k) => `${k}${unit || '곳'}` : (k) => `${k} ${unit || (k === 1 ? 'place' : 'places')}`
  return {
    ...base, n, countLabel: countLabel || base.countLabel,
    show: (k) => (ko ? `${n(k)} 보기` : `Show ${n(k)}`),
    matching: (k, total) => (ko ? <>조건에 맞는 <b>{n(k)}</b> / 전체 {n(total)}</> : <><b>{k}</b> of {n(total)} match</>),
    backSpot: (k) => (ko ? `← 이 자리 ${n(k)} 목록` : `← This spot (${k})`),
    backMatch: (k) => (ko ? `← 조건에 맞는 ${n(k)} 목록` : `← ${k} that match`),
    backAll: (k) => (ko ? `← 전체 ${n(k)} 목록` : `← All ${n(k)}`),
    spot: (k) => (ko ? `이 자리 ${n(k)}` : `This spot · ${n(k)}`),
    showAll: (k) => (ko ? `전체 ${n(k)} 보기` : `Show all ${n(k)}`),
    showMatching: (k) => (ko ? `조건에 맞는 ${n(k)} 보기` : `Show the ${n(k)} that match`),
    clusterTitle: (k, names) => `${n(k)}: ${names}`,
    totalLine: (k) => (ko ? <><b>{countLabel || base.countLabel}</b> {n(k)}</> : <b>{n(k)}</b>),
  }
}

// ---------------------------------------------------------------- data → one normalized config
function normalize(props) {
  const { data, children, ...rest } = props
  const raw = { ...(data || {}) }
  for (const [key, value] of Object.entries(rest)) if (value !== undefined) raw[key] = value
  const locale = raw.locale === 'ko' ? 'ko' : 'en'
  const legend = (Array.isArray(raw.legend) ? raw.legend : []).filter((g) => g && g.id != null)
    .map((g) => ({ ...g, id: String(g.id), color: safeColor(g.color) || TONES[g.tone] || TONES.neutral }))
  const legendIndex = Object.fromEntries(legend.map((g, i) => [g.id, i]))
  const dday = raw.dday === false ? null : { field: 'date', ...(raw.dday && typeof raw.dday === 'object' ? raw.dday : {}) }
  const items = (Array.isArray(raw.items) ? raw.items : []).filter(Boolean).map((x, i) => {
    const days = dday ? daysUntil(x[dday.field]) : null
    const muted = x.muted === true || (days != null && days < 0)
    const gi = x.group != null && legendIndex[String(x.group)] != null ? legendIndex[String(x.group)] : -1
    const color = muted ? TONES.muted : gi >= 0 ? legend[gi].color : safeColor(x.color) || TONES[x.tone] || TONES.neutral
    return {
      ...x, id: String(x.id ?? x.key ?? i), _i: i, _days: days, _muted: muted, _gi: gi < 0 ? legend.length : gi, _color: color,
      lat: Number(x.lat ?? x.latitude), lon: Number(x.lon ?? x.lng ?? x.longitude),
    }
  })
  const filters = (Array.isArray(raw.filters) ? raw.filters : []).filter((f) => f && (f.field || (f.options && f.options.length)))
    .map((f, i) => ({ ...f, id: String(f.id ?? f.field ?? `filter${i}`), label: f.label ?? String(f.field ?? '') }))
  const sorts = (Array.isArray(raw.sorts) ? raw.sorts : []).filter((o) => o && o.field)
    .map((o, i) => ({ ...o, id: String(o.id ?? `${o.field}${o.desc ? '-desc' : ''}-${i}`), label: o.label ?? String(o.field) }))
  const search = raw.search === false ? null : {
    placeholder: raw.search && raw.search.placeholder,
    fields: (raw.search && raw.search.fields) || ['title', 'subtitle'],
  }
  return {
    locale, title: raw.title || '', updated: raw.updated || '', unit: raw.unit, countLabel: raw.countLabel,
    countBy: raw.countBy && raw.countBy.field ? raw.countBy : null, legend, legendNote: raw.legendNote || '',
    mutedLabel: raw.mutedLabel, highlight: raw.highlight != null ? String(raw.highlight) : null,
    cluster: raw.cluster && raw.cluster.field ? raw.cluster : null, dday, search, filters, sorts,
    defaultSort: sorts.some((o) => o.id === raw.defaultSort) ? raw.defaultSort : (sorts[0] && sorts[0].id) || null,
    jumpLabel: raw.jumpLabel, hint: raw.hint, height: Math.max(240, Number(raw.height) || 520),
    center: Array.isArray(raw.center) && raw.center.length === 2 ? raw.center.map(Number) : null, zoom: Number(raw.zoom) || null,
    tiles: { ...OSM, ...(raw.tiles || {}) }, items, tagPins: items.some((x) => x.pin && typeof x.pin === 'object'),
    store: String(raw.id ?? raw.title ?? ''),
  }
}

// ---------------------------------------------------------------- filters and sorting
// One chip is one filter. Its options match by `value` (equal, or in a list field), `values`, a
// `min`–`max` range (max excluded; `days: true` measures a date in days from today) or `missing`.
// Several options in one chip: any of them (`match: 'all'` — every one). Chips together: all of them.
function optionsOf(f, items) {
  if (Array.isArray(f.options) && f.options.length) {
    const seen = new Set()
    return f.options.map((o, i) => {
      let key = String(o.id ?? ('value' in o ? o.value : i))
      if (seen.has(key)) key = `${key}#${i}`
      seen.add(key)
      return { ...o, key, label: o.label ?? String('value' in o ? o.value : key) }
    })
  }
  const counts = new Map()
  for (const x of items) {
    const value = x[f.field]
    for (const one of Array.isArray(value) ? value : [value]) if (filled(one)) counts.set(one, (counts.get(one) || 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .map(([value]) => ({ key: String(value), value, label: (f.labels && f.labels[value]) ?? String(value) }))
}
function optHit(f, o, x) {
  if (typeof o.test === 'function') return !!o.test(x)
  const field = o.field ?? f.field
  let value = field != null ? x[field] : undefined
  if (o.missing) return !filled(value)
  if (!filled(value)) return false
  if (o.days ?? f.days) { value = daysUntil(value); if (value == null) return false }
  if ('value' in o) return Array.isArray(value) ? value.some((v) => String(v) === String(o.value)) : String(value) === String(o.value)
  if (Array.isArray(o.values)) { const want = o.values.map(String); return (Array.isArray(value) ? value : [value]).some((v) => want.includes(String(v))) }
  if (o.min != null || o.max != null) {
    const n = Number(value)
    return Number.isFinite(n) && (o.min == null || n >= o.min) && (o.max == null || n < o.max)
  }
  return !!value
}
function filterOk(f, x, chosenKeys, opts) {
  const chosen = (chosenKeys || []).map((key) => opts.find((o) => o.key === key)).filter(Boolean)
  if (!chosen.length) return true
  return f.match === 'all' ? chosen.every((o) => optHit(f, o, x)) : chosen.some((o) => optHit(f, o, x))
}
const squash = (value) => String(value ?? '').replace(/\s+/g, '').toLowerCase()
const textOk = (x, q, fields) => !q || fields.some((field) => {
  const value = x[field]
  return (Array.isArray(value) ? value : [value]).some((v) => squash(v).includes(squash(q)))
})
function compare(spec, a, b, locale) {
  const va = a[spec.field]
  const vb = b[spec.field]
  if (!filled(va) || !filled(vb)) return filled(va) === filled(vb) ? 0 : filled(va) ? -1 : 1 // missing values last
  const na = Number(va)
  const nb = Number(vb)
  const r = Number.isFinite(na) && Number.isFinite(nb) ? na - nb : String(va).localeCompare(String(vb), locale, { numeric: true })
  return spec.desc ? -r : r
}
function useView(cfg, flt, q, sort) {
  return useMemo(() => {
    const opts = Object.fromEntries(cfg.filters.map((f) => [f.id, optionsOf(f, cfg.items)]))
    const pass = (x, except) => textOk(x, q.trim(), cfg.search ? cfg.search.fields : []) &&
      cfg.filters.every((f) => f.id === except || filterOk(f, x, flt[f.id], opts[f.id]))
    const spec = cfg.sorts.find((o) => o.id === sort) || null
    const list = cfg.items.filter((x) => pass(x))
      .sort((a, b) => (a._muted - b._muted) || (spec ? compare(spec, a, b, cfg.locale) : 0) || a._i - b._i)
    const counts = {}
    for (const f of cfg.filters) {
      const base = f.match === 'all' ? list : cfg.items.filter((x) => pass(x, f.id))
      counts[f.id] = Object.fromEntries(opts[f.id].map((o) => [o.key, base.filter((x) => optHit(f, o, x)).length]))
    }
    const active = cfg.filters.filter((f) => (flt[f.id] || []).length).length + (q.trim() ? 1 : 0)
    return { list, ids: new Set(list.map((x) => x.id)), sig: list.map((x) => x.id).join('|'), counts, opts, active }
  }, [cfg, flt, q, sort])
}
function chipText(f, chosenKeys, opts, T) {
  const chosen = opts.filter((o) => (chosenKeys || []).includes(o.key))
  if (!chosen.length) return f.label
  if (f.match === 'all') return `${f.label} ${chosen.length}`
  const first = chosen[0].chip || chosen[0].label
  return chosen.length > 1 ? T.more(first, chosen.length - 1) : first
}

// ---------------------------------------------------------------- one place, as text and pictures
const photosOf = (x) => (Array.isArray(x.photos) ? x.photos : [])
  .map((p) => (typeof p === 'string' ? { src: p, cap: '' } : p && p.src ? { src: String(p.src), cap: p.cap ?? p.kind ?? '' } : null)).filter(Boolean)
const pinText = (x) => (x.pin && typeof x.pin === 'object' ? [x.pin.main, x.pin.sub, x.pin.badge].filter(Boolean).join(' ') : typeof x.pin === 'string' ? x.pin : '')
function ddayOf(x, cfg, T) {
  const d = x._days
  if (d == null) return ''
  if (d < 0) return (cfg.dday && cfg.dday.past) || T.past
  if (d === 0) return (cfg.dday && cfg.dday.today) || T.today
  return `D-${d}`
}
const toneText = (tone) => (tone ? styles[`t_${tone}`] : null)

function pinHtml(x, on) {
  const cls = cx(styles.pin, x._muted && styles.muted, on && styles.on)
  // data-pmap-pin names the place's group (and data-pmap-on the place on screen) for scripts and tests.
  const attrs = `style="--c:${x._color}" data-pmap-pin="${esc(x.group ?? 'place')}"${on ? ' data-pmap-on="true"' : ''}`
  const p = x.pin
  if (p && typeof p === 'object') {
    const tab = p.tab ? `<small class="${styles.tab}">${esc(p.tab)}</small>` : ''
    const badge = p.badge ? `<em class="${cx(styles.pinBadge, toneText(p.badgeTone || 'accent'))}">${esc(p.badge)}</em>` : ''
    const sub = p.sub || badge ? `<span class="${cx(styles.pinSub, toneText(p.subTone))}">${esc(p.sub || '')}${badge}</span>` : ''
    return `<div class="${cx(cls, styles.pinTag)}" ${attrs}>${tab}<b>${esc(p.main ?? x.title)}</b>${sub}</div>`
  }
  const text = typeof p === 'string' && p ? p : shorten(x.title, 16)
  return `<div class="${cx(cls, styles.pinPill)}" ${attrs}><b>${esc(text)}</b></div>`
}
function clusterSummary(list, cfg) {
  if (!cfg.cluster) return ''
  const values = list.map((x) => Number(x[cfg.cluster.field])).filter(Number.isFinite)
  if (!values.length) return ''
  const v = cfg.cluster.pick === 'max' ? Math.max(...values) : Math.min(...values)
  return `${cfg.cluster.prefix || ''}${formatValue(v, cfg.cluster.format, cfg.locale)}${cfg.cluster.suffix || ''}`
}
function clusterHtml(list, cfg, T) {
  const lead = cfg.highlight && list.some((x) => String(x.group) === cfg.highlight && !x._muted)
  const leadColor = lead ? (cfg.legend.find((g) => g.id === cfg.highlight) || {}).color : null
  const sum = clusterSummary(list, cfg)
  return `<div class="${cx(styles.pin, styles.pinPill, styles.cluster, lead && styles.lead)}" data-pmap-pin="cluster"${lead ? ` style="--lead:${leadColor}"` : ''}>` +
    `${lead ? '<i></i>' : ''}<b>${esc(T.n(list.length))}</b>${sum ? `<span>${esc(sum)}</span>` : ''}</div>`
}
// Leaflet makes a marker focusable (role="button") but only opens popups on Enter: Enter and Space here
// do what a click does.
const onActivate = (marker, act) => marker.on('keydown', (e) => {
  const key = e.originalEvent && e.originalEvent.key
  if (key !== 'Enter' && key !== ' ') return
  e.originalEvent.preventDefault()
  act()
})

// A pin's size on screen, estimated from its text (wide CJK characters, narrower Latin ones).
const WIDE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/
const textWidth = (text, px) => [...String(text ?? '')].reduce((sum, ch) => sum + (WIDE.test(ch) ? px : px * 0.6), 0)
function pinBox(x) {
  const p = x.pin
  if (p && typeof p === 'object') {
    return { w: Math.max(textWidth(p.main ?? x.title, 13.5), textWidth(`${p.sub || ''} ${p.badge || ''}`, 11), textWidth(p.tab, 10.5) + 12) + 22, h: 52 }
  }
  return { w: textWidth(typeof p === 'string' && p ? p : shorten(x.title, 16), 13) + 24, h: 30 }
}
// Pins that would overlap on screen merge into one bubble, redrawn on every zoom. A bubble sits at the middle of its
// places and has a size of its own, so merging repeats until nothing drawn overlaps.
function clusterItems(map, list, cfg, T) {
  const boxOf = (g) => (g.list.length === 1 ? pinBox(g.list[0]) : { w: textWidth(`${T.n(g.list.length)} ${clusterSummary(g.list, cfg)}`, 12.5) + 30, h: 30 })
  const groups = list.map((x) => {
    const p = map.latLngToLayerPoint([x.lat, x.lon])
    return { p, pts: [p], list: [x], box: pinBox(x) }
  })
  for (let merged = true; merged;) {
    merged = false
    for (let i = 0; i < groups.length && !merged; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i]
        const b = groups[j]
        if (Math.abs(a.p.x - b.p.x) < (a.box.w + b.box.w) / 2 + 4 && Math.abs(a.p.y - b.p.y) < Math.max(a.box.h, b.box.h)) {
          const pts = a.pts.concat(b.pts)
          const g = { pts, list: a.list.concat(b.list), p: { x: pts.reduce((sum, q) => sum + q.x, 0) / pts.length, y: pts.reduce((sum, q) => sum + q.y, 0) / pts.length } }
          g.box = boxOf(g)
          groups.splice(j, 1)
          groups[i] = g
          merged = true
          break
        }
      }
    }
  }
  return groups
}

// ---------------------------------------------------------------- the map (Leaflet)
// Room around fitted places: pins stand above their point, the legend covers the top, the count the bottom.
const fitPad = (big, tagPins) => ({ paddingTopLeft: [big ? 70 : 44, (tagPins ? 70 : 52) + (big ? 40 : 56)], paddingBottomRight: [big ? 70 : 44, big ? 80 : 72] })
// initial: { id, zoom } that place · { ids } those places · none → every place.
// focus: { id, zoom, tick } moves to that place whenever it changes. fitSig: refit when the filtered set changes.
function MapCanvas({ cfg, T, items, byId, selId, initial, focus, onPick, onCluster, wheel, big, fitSig }) {
  const boxRef = useRef(null)
  const st = useRef({})
  const cb = useRef({})
  cb.current = { cfg, T, items, byId, selId, onPick, onCluster }
  const initRef = useRef(initial)
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState(null)

  const draw = () => {
    const { map, L, layer } = st.current
    if (!map || !L || !layer) return
    const { cfg: c, T: t, items: all, byId: known, selId: sel } = cb.current
    layer.clearLayers()
    const addPin = (x, on) => {
      const marker = L.marker([x.lat, x.lon], {
        icon: L.divIcon({ className: styles.icon, html: pinHtml(x, on), iconSize: [0, 0] }),
        title: [x.title, pinText(x)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · '),
        zIndexOffset: on ? 3000 : x._muted ? -300 : (c.legend.length - x._gi) * 100,
        riseOnHover: true,
      })
      const open = () => cb.current.onPick && cb.current.onPick(x.id)
      marker.on('click', open)
      onActivate(marker, open)
      layer.addLayer(marker)
    }
    const addCluster = (list) => {
      const lat = list.reduce((sum, x) => sum + x.lat, 0) / list.length
      const lon = list.reduce((sum, x) => sum + x.lon, 0) / list.length
      const marker = L.marker([lat, lon], {
        icon: L.divIcon({ className: styles.icon, html: clusterHtml(list, c, t), iconSize: [0, 0] }),
        title: t.clusterTitle(list.length, list.map((x) => x.title).join(', ')), zIndexOffset: 1500, riseOnHover: true,
      })
      const open = () => {
        if (map.getZoom() >= 17 && cb.current.onCluster) cb.current.onCluster(list.map((x) => x.id))
        else map.fitBounds(L.latLngBounds(list.map((x) => [x.lat, x.lon])), { ...fitPad(big, c.tagPins), maxZoom: 18 })
      }
      marker.on('click', open)
      onActivate(marker, open)
      layer.addLayer(marker)
    }
    for (const g of clusterItems(map, all.filter((x) => hasLoc(x) && x.id !== sel), c, t)) {
      if (g.list.length === 1) addPin(g.list[0], false)
      else addCluster(g.list)
    }
    if (sel && known[sel] && hasLoc(known[sel])) addPin(known[sel], true)
  }

  useEffect(() => {
    let dead = false
    let map = null
    let ro = null
    loadLeaflet().then((L) => {
      if (dead || !boxRef.current) return
      const { cfg: c, items: all, byId: known } = cb.current
      map = L.map(boxRef.current, { scrollWheelZoom: !!wheel, zoomSnap: 0.5 })
      map.attributionControl.setPosition('bottomleft')
      map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>')
      L.tileLayer(c.tiles.url, { maxZoom: c.tiles.maxZoom || 19, attribution: c.tiles.attribution || '' }).addTo(map)
      st.current = { map, L, layer: L.layerGroup().addTo(map) }
      const init = initRef.current || {}
      const ids = (init.ids || []).filter((id) => known[id] && hasLoc(known[id]))
      const located = all.filter(hasLoc)
      if (init.id && known[init.id] && hasLoc(known[init.id])) map.setView([known[init.id].lat, known[init.id].lon], init.zoom || 15)
      else if (ids.length) map.fitBounds(ids.map((id) => [known[id].lat, known[id].lon]), { ...fitPad(big, c.tagPins), maxZoom: 18 })
      else if (c.center) map.setView(c.center, c.zoom || 13)
      else if (located.length) map.fitBounds(located.map((x) => [x.lat, x.lon]), { ...fitPad(big, c.tagPins), maxZoom: c.zoom || 16 })
      else map.setView([37.5665, 126.978], c.zoom || 11)
      map.on('zoomend', draw)
      if (!wheel) {
        map.on('click', () => map.scrollWheelZoom.enable())
        map.on('mouseout', () => map.scrollWheelZoom.disable())
      }
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(() => map && map.invalidateSize())
        ro.observe(boxRef.current)
      }
      setReady(true)
    }).catch((e) => !dead && setErr(String((e && e.message) || e)))
    return () => {
      dead = true
      if (ro) ro.disconnect()
      if (map) map.remove()
      st.current = {}
    }
  }, [])

  useEffect(() => { if (ready) draw() }, [ready, selId, items])

  // The filtered places change: show them all, unless the place being looked at is still among them.
  const firstFit = useRef(true)
  useEffect(() => {
    if (!ready) return
    if (firstFit.current) { firstFit.current = false; return }
    const { map } = st.current
    const { items: all, selId: sel } = cb.current
    const located = all.filter(hasLoc)
    if (!map || !located.length || (sel && all.some((x) => x.id === sel))) return
    map.fitBounds(located.map((x) => [x.lat, x.lon]), { ...fitPad(big, cb.current.cfg.tagPins), maxZoom: 16, animate: true })
  }, [ready, fitSig])

  useEffect(() => {
    const { map } = st.current
    if (!ready || !map || !focus) return
    const x = cb.current.byId[focus.id]
    if (x && hasLoc(x)) map.setView([x.lat, x.lon], Math.max(map.getZoom(), focus.zoom || 15), { animate: true })
  }, [ready, focus])

  return (
    <div className={cx(styles.mapBox, big && styles.mapBoxBig)} data-pmap="map">
      <div className={styles.map} ref={boxRef} />
      {!ready && !err && <div className={styles.msg} role="status">{T.loading}</div>}
      {err && <div className={styles.msg} role="alert">{T.failed(err)}</div>}
    </div>
  )
}

function Legend({ cfg, T, hasMuted, note }) {
  return (
    <>
      {cfg.legend.map((g) => <span key={g.id}><i className={styles.dot} style={{ '--c': g.color }} />{g.label ?? g.id}</span>)}
      <span className={styles.legendCluster}><i className={styles.dot} style={{ '--c': TONES.neutral }} />{T.several}</span>
      {hasMuted && <span><i className={styles.dot} style={{ '--c': TONES.muted }} />{cfg.mutedLabel || T.muted}</span>}
      {note && cfg.legendNote && <span className={styles.legendNote}>{cfg.legendNote}</span>}
    </>
  )
}

// ---------------------------------------------------------------- filter chips (like a property app's map)
const FILTER_ICON = <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4.5h7.5M13.5 4.5H14M2 11.5h1.5M7.5 11.5H14M11.5 2.5v4M5.5 9.5v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" /></svg>
const CARET = <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.6l3 3 3-3" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>

function FilterGroup({ f, view, flt, setFlt, T }) {
  const chosen = flt[f.id] || []
  const opts = view.opts[f.id].filter((o) => !f.hideEmpty || (view.counts[f.id][o.key] || 0) > 0 || chosen.includes(o.key))
  const toggle = (key) => setFlt((current) => {
    const now = current[f.id] || []
    const next = f.single ? (now.includes(key) ? [] : [key]) : now.includes(key) ? now.filter((k) => k !== key) : [...now, key]
    return { ...current, [f.id]: next }
  })
  return (
    <div className={styles.grp} role="group" aria-label={f.label}>
      <div className={styles.grpTitle}>
        {f.label}{f.help && <span>{f.help}</span>}
        {chosen.length > 0 && <button type="button" className={styles.grpClear} onClick={() => setFlt((current) => ({ ...current, [f.id]: [] }))}>{T.clear}</button>}
      </div>
      <div className={styles.opts}>
        {opts.map((o) => {
          const count = view.counts[f.id][o.key] || 0
          const on = chosen.includes(o.key)
          return (
            <button key={o.key} type="button" className={cx(styles.opt, on && styles.optOn)} aria-pressed={on} disabled={!on && count === 0} onClick={() => toggle(o.key)}>
              <span>{o.label}</span>{o.sub && <small>{o.sub}</small>}<i>{count}</i>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// A chip's panel opens under it (a sheet from the bottom on a phone). A pick applies at once; a click
// outside or Esc closes it, and Esc does not close the full-screen view around it.
function FilterPanel({ which, anchor, cfg, view, flt, setFlt, onReset, onClose, T }) {
  const ref = useRef(null)
  const sheet = typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(max-width: 639px)').matches
  const [pos, setPos] = useState(null)
  const live = useRef({})
  live.current = { onClose }
  const focused = useRef(false)
  useEffect(() => {
    if (sheet) return undefined
    let raf = 0
    const place = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        if (!anchor || !anchor.isConnected) return live.current.onClose(false)
        const r = anchor.getBoundingClientRect()
        const width = Math.min(which === '*' ? 580 : 380, window.innerWidth - 16)
        const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8)
        const top = Math.min(r.bottom + 6, window.innerHeight - 140)
        setPos({ left, top, width, maxHeight: Math.max(180, window.innerHeight - top - 12) })
      })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [anchor, which, sheet])
  useEffect(() => {
    const down = (e) => { const t = e.target; if (ref.current && !ref.current.contains(t) && !(anchor && anchor.contains(t))) live.current.onClose(false) }
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); live.current.onClose(true) }
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && ref.current && ref.current.contains(document.activeElement)) e.stopPropagation()
    }
    document.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true) }
  }, [anchor])
  useEffect(() => {
    if (focused.current || (!sheet && !pos) || !ref.current) return
    focused.current = true
    const first = ref.current.querySelector('button[aria-pressed]:not([disabled])') || ref.current.querySelector('button')
    if (first) first.focus({ preventScroll: true })
  }, [pos, sheet])
  const groups = which === '*' ? cfg.filters : cfg.filters.filter((f) => f.id === which)
  const one = groups.length === 1 && which !== '*' ? groups[0] : null
  const style = sheet ? undefined : pos ? { left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight } : { left: 0, top: 0, visibility: 'hidden' }
  return (
    <>
      {sheet && <div className={styles.dim} aria-hidden="true" />}
      <div ref={ref} className={cx(styles.panel, sheet && styles.sheet)} style={style} role="dialog" aria-label={one ? T.filterOf(one.label) : T.allFilters} data-pmap="filter-panel">
        <div className={styles.panelBody}>
          {groups.map((f) => <FilterGroup key={f.id} f={f} view={view} flt={flt} setFlt={setFlt} T={T} />)}
        </div>
        <div className={styles.panelFoot}>
          <button type="button" className={styles.panelReset} onClick={() => (one ? setFlt((current) => ({ ...current, [one.id]: [] })) : onReset())}>{one ? T.clearThis : T.resetAll}</button>
          <button type="button" className={styles.panelDone} onClick={() => onClose(true)} data-pmap="filter-done">{T.show(view.list.length)}</button>
        </div>
      </div>
    </>
  )
}

function FilterBar({ cfg, view, flt, setFlt, q, setQ, onReset, big, host, T }) {
  const [open, setOpen] = useState(null) // { id, el }
  const openRef = useRef(null)
  openRef.current = open
  const toggle = (id, el) => setOpen((current) => (current && current.id === id ? null : { id, el }))
  const close = (restore) => {
    const o = openRef.current
    setOpen(null)
    if (restore && o && o.el && o.el.isConnected) setTimeout(() => o.el.focus({ preventScroll: true }), 0)
  }
  const target = (host && host.current) || (typeof document !== 'undefined' ? document.body : null)
  return (
    <>
      <div className={cx(styles.bar, big && styles.barBig)} role="toolbar" aria-label={T.toolbar} data-pmap="filters">
        {cfg.search && <input className={styles.search} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={cfg.search.placeholder || T.search} aria-label={T.searchLabel} data-pmap="search" />}
        {cfg.filters.length > 1 && (
          <button type="button" className={cx(styles.chip, view.active > 0 && styles.chipOn, open && open.id === '*' && styles.chipOpen)} aria-haspopup="dialog" aria-expanded={!!(open && open.id === '*')} onClick={(e) => toggle('*', e.currentTarget)} data-pmap-chip="*">
            {FILTER_ICON}<span>{T.filters}</span>{view.active > 0 && <b>{view.active}</b>}
          </button>
        )}
        {cfg.filters.map((f) => {
          const chosen = flt[f.id] || []
          return (
            <button key={f.id} type="button" className={cx(styles.chip, chosen.length > 0 && styles.chipOn, open && open.id === f.id && styles.chipOpen)} aria-haspopup="dialog" aria-expanded={!!(open && open.id === f.id)} onClick={(e) => toggle(f.id, e.currentTarget)} data-pmap-chip={f.id}>
              <span>{chipText(f, chosen, view.opts[f.id], T)}</span>{CARET}
            </button>
          )
        })}
        {view.active > 0 && <button type="button" className={cx(styles.chip, styles.chipReset)} onClick={() => { setOpen(null); onReset() }} data-pmap-chip="reset">↺ {T.reset}</button>}
      </div>
      {open && target && createPortal(<FilterPanel which={open.id} anchor={open.el} cfg={cfg} view={view} flt={flt} setFlt={setFlt} onReset={onReset} onClose={close} T={T} />, target)}
    </>
  )
}

function SortSelect({ cfg, sort, setSort, T }) {
  if (cfg.sorts.length < 2) return null
  return (
    <label className={styles.sort}>{T.sort}
      <select value={sort || ''} onChange={(e) => setSort(e.target.value)} data-pmap="sort">
        {cfg.sorts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  )
}

// The count under the map, like a property map's: how many match, of how many; split by a field.
function CountPill({ cfg, view, total, onClick, T }) {
  const by = cfg.countBy
  let parts = []
  if (by) {
    const counts = new Map()
    for (const x of view.list) { const key = String(x[by.field] ?? ''); counts.set(key, (counts.get(key) || 0) + 1) }
    const keys = by.labels ? Object.keys(by.labels) : [...counts.keys()]
    parts = keys.map((key) => `${(by.labels && by.labels[key]) ?? key} ${counts.get(key) || 0}`)
  }
  return (
    <button type="button" className={styles.count} onClick={onClick} data-pmap="count">
      <span><b>{T.countLabel} {view.list.length}</b>{view.list.length !== total && <em> / {total}</em>}</span>
      {parts.length > 0 && <span className={styles.countSub}>{parts.join(' · ')}</span>}
    </button>
  )
}

function Card({ x, cfg, T, big, onClick }) {
  const c = x.card || {}
  const photos = photosOf(x)
  const head = c.price ?? (x.pin && typeof x.pin === 'object' ? x.pin.main : null)
  const dd = ddayOf(x, cfg, T)
  const meta = c.meta ?? x.subtitle
  return (
    <button type="button" className={cx(styles.card, big && styles.cardBig)} onClick={onClick} data-pmap="card">
      <span className={styles.cardImg}>{photos[0] ? <img src={photos[0].src} alt="" loading="lazy" /> : null}{photos.length > 0 && <i>{T.photoCount(photos.length)}</i>}</span>
      <span className={styles.cardBody}>
        <span className={styles.cardTop}><b>{head ?? x.title}</b>{dd && <span className={styles.badge} style={{ '--c': x._color }}>{dd}</span>}</span>
        {head != null && <span className={styles.cardTitle}>{x.title}</span>}
        {filled(meta) && <span className={styles.cardMeta}>{meta}</span>}
        {(c.accent || c.badge) && (
          <span className={styles.cardAccent}>
            {c.accent && <span className={toneText(c.accentTone)}>{c.accent}{c.accentBadge && <em className={toneText(c.accentBadgeTone || 'danger')}> {c.accentBadge}</em>}</span>}
            {c.badge && <span className={cx(styles.badge, styles.badgeEnd)} style={{ '--c': toneColor(c.badgeTone, x) }}>{c.badge}</span>}
          </span>
        )}
        {big && filled(c.note) && <span className={styles.cardMeta}>{c.note}</span>}
      </span>
    </button>
  )
}

function InfoValue({ row, item }) {
  const tel = row.tel ? String(row.tel).replace(/[^\d+]/g, '') : null
  return (
    <>
      {row.badge && <span className={styles.badge} style={{ '--c': toneColor(row.tone, item) }}>{row.badge}</span>}{row.badge && ' '}
      {row.href ? <a href={row.href} target="_blank" rel="noopener">{row.value ?? row.href}</a> : row.value}
      {tel && <>{filled(row.value) ? ' ' : ''}<a href={`tel:${tel}`}>{row.telText || row.tel}</a></>}
    </>
  )
}

// ---------------------------------------------------------------- full screen: map + the place (or the list)
function Explorer({ cfg, T, cat, view, flt, setFlt, q, setQ, sort, setSort, onReset, open, onClose }) {
  const { items, byId, hasMuted } = cat
  const [sel, setSel] = useState(open.id || null)
  const [spot, setSpot] = useState(open.ids && open.ids.length ? open.ids : null)
  const [photo, setPhoto] = useState(0)
  const [zoomed, setZoomed] = useState(false)
  const [focus, setFocus] = useState(null)
  const dialogRef = useRef(null)
  const panelRef = useRef(null)
  const thumbsRef = useRef(null)
  const openerRef = useRef(typeof document !== 'undefined' ? document.activeElement : null)
  const initial = useRef(open.id ? { id: open.id, zoom: 15 } : open.ids ? { ids: open.ids } : null)

  const it = sel ? byId[sel] : null
  const photos = it ? photosOf(it) : []
  const n = photos.length
  const cur = n ? photos[Math.min(photo, n - 1)] : null
  const step = (d) => setPhoto((i) => (n ? (i + d + n) % n : 0))
  const live = useRef({})
  live.current = { zoomed, n, it, onClose }

  const toTop = () => { if (panelRef.current) panelRef.current.scrollTop = 0 }
  const pick = (id, how) => {
    setSel(id)
    setPhoto(0)
    setZoomed(false)
    if (how === 'list') setFocus({ id, zoom: 16, tick: Date.now() })
    toTop()
  }
  const toList = () => { setSel(null); setZoomed(false); toTop() }
  const jump = () => {
    const target = it && it.jump != null ? String(it.jump) : ''
    onClose()
    if (!target) return
    setTimeout(() => {
      const el = target.startsWith('#') ? document.getElementById(decodeURIComponent(target.slice(1)))
        : [...document.querySelectorAll('main :is(h1, h2, h3, h4, h5, h6)')].find((h) => h.textContent.includes(target))
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 76, behavior: 'smooth' })
    }, 60)
  }

  // A native modal dialog: the browser's top layer (above any page z-index) and an inert page behind.
  const attach = useCallback((node) => {
    dialogRef.current = node
    if (node && !node.open && typeof node.showModal === 'function') {
      try { node.showModal() } catch (e) { node.setAttribute('open', '') }
      const close = node.querySelector('[data-pmap="close"]')
      if (close) close.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const html = document.documentElement
    const body = document.body
    const before = [html.style.overflow, body.style.overflow]
    html.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    const onKey = (e) => {
      const s = live.current
      if (e.key === 'Escape') {
        e.preventDefault() // the dialog's own close request would skip the steps below
        if (s.zoomed) setZoomed(false)
        else s.onClose()
        return
      }
      const a = document.activeElement
      if (a && (/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) || (a.closest && a.closest('.leaflet-container')))) return
      if (!s.it || s.n < 2) return
      if (e.key === 'ArrowRight') { e.preventDefault(); setPhoto((i) => (i + 1) % s.n) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setPhoto((i) => (i - 1 + s.n) % s.n) }
    }
    const dialog = dialogRef.current
    const onCancel = (e) => { e.preventDefault(); live.current.onClose() }
    window.addEventListener('keydown', onKey)
    if (dialog) dialog.addEventListener('cancel', onCancel)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (dialog) dialog.removeEventListener('cancel', onCancel)
      html.style.overflow = before[0]
      body.style.overflow = before[1]
      const opener = openerRef.current
      if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true })
    }
  }, [])

  // Keep the current thumbnail in view (scrolls the strip only).
  useEffect(() => {
    const box = thumbsRef.current
    const el = box && box.children[photo]
    if (!el) return
    if (el.offsetLeft < box.scrollLeft) box.scrollLeft = el.offsetLeft - 4
    else if (el.offsetLeft + el.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = el.offsetLeft + el.offsetWidth - box.clientWidth + 4
  }, [photo, sel])

  // A filter that drops the place on screen goes back to the list.
  useEffect(() => { if (sel && !view.ids.has(sel)) { setSel(null); setZoomed(false) } }, [view.sig])

  const list = spot ? spot.filter((id) => view.ids.has(id)).map((id) => byId[id]).filter(Boolean) : view.list
  const filtered = view.list.length !== items.length
  const title = cfg.title || T.title
  const info = it ? (Array.isArray(it.info) ? it.info : []).filter((row) => row && (filled(row.value) || row.badge || row.href || row.tel)) : []
  const links = it ? (Array.isArray(it.links) ? it.links : []).filter((l) => l && l.href) : []
  const tags = it ? (Array.isArray(it.tags) ? it.tags : []).map((t) => (typeof t === 'string' ? { text: t } : t)).filter((t) => t && filled(t.text)) : []
  const dd = it ? ddayOf(it, cfg, T) : ''

  return createPortal(
    <dialog ref={attach} className={styles.x} aria-label={T.dialog(title)} data-pmap="explorer">
      <div className={styles.xTop}>
        <div className={styles.xName}>{title}<span>{filtered ? `${view.list.length} / ${T.n(items.length)}` : T.n(items.length)}{cfg.updated ? ` · ${cfg.updated}` : ''}</span></div>
        <div className={styles.xLegend}><Legend cfg={cfg} T={T} hasMuted={hasMuted} note /></div>
        <button type="button" className={styles.xClose} onClick={onClose} aria-label={T.close} title={T.close} data-pmap="close">×</button>
      </div>
      {(cfg.filters.length > 0 || cfg.search) && <FilterBar cfg={cfg} view={view} flt={flt} setFlt={setFlt} q={q} setQ={setQ} onReset={onReset} big host={dialogRef} T={T} />}
      <div className={styles.xBody}>
        <div className={styles.xMap}>
          <MapCanvas cfg={cfg} T={T} items={view.list} byId={byId} selId={sel} initial={initial.current} focus={focus} fitSig={view.sig}
            onPick={(id) => pick(id, 'map')} onCluster={(ids) => { setSpot(ids); setSel(null); setZoomed(false); toTop() }} wheel big />
          <CountPill cfg={cfg} view={view} total={items.length} onClick={() => { setSpot(null); toList() }} T={T} />
        </div>
        <aside className={styles.xPanel} ref={panelRef} aria-label={it ? it.title : T.list} data-pmap="panel">
          {it ? (
            <div>
              <div className={styles.dbar}>
                <button type="button" className={styles.back} onClick={toList} data-pmap="back">{spot ? T.backSpot(list.length) : filtered ? T.backMatch(view.list.length) : T.backAll(items.length)}</button>
                {tags.map((t, i) => <span key={i} className={styles.badge} style={{ '--c': toneColor(t.tone, it) }}>{t.text}</span>)}
                {dd && <span className={styles.badge} style={{ '--c': it._color }}>{dd}</span>}
              </div>
              <div className={styles.viewer}>
                {cur
                  ? <img className={styles.photo} src={cur.src} alt={cur.cap ? `${it.title}, ${cur.cap}` : it.title} onClick={() => setZoomed(true)} data-pmap="photo" />
                  : <div className={styles.nophoto}>{T.noPhoto}</div>}
                {n > 1 && <button type="button" className={cx(styles.nav, styles.prev)} onClick={() => step(-1)} aria-label={T.prev}>‹</button>}
                {n > 1 && <button type="button" className={cx(styles.nav, styles.next)} onClick={() => step(1)} aria-label={T.next} data-pmap="next">›</button>}
                {cur && cur.cap && <span className={styles.kind}>{cur.cap}</span>}
                {n > 0 && <span className={styles.counter} data-pmap="counter">{Math.min(photo, n - 1) + 1} / {n}</span>}
              </div>
              {n > 1 && (
                <div className={styles.thumbs} ref={thumbsRef}>
                  {photos.map((p, i) => (
                    <button type="button" key={`${p.src}#${i}`} className={cx(i === photo && styles.thumbOn)} onClick={() => setPhoto(i)} aria-label={`${i + 1} / ${n}${p.cap ? `, ${p.cap}` : ''}`}>
                      <img src={p.src} alt="" loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
              <div className={styles.body}>
                {n > 0 && <div className={styles.photoNote}>{it.photoNote || T.photos(n)}</div>}
                <div className={styles.title} data-pmap="title">{it.title}</div>
                {filled(it.subtitle) && <div className={styles.addr}>{it.subtitle}</div>}
                {filled(it.headline) && <div className={styles.headline}><b>{it.headline}</b>{filled(it.headlineSub) && <span>{it.headlineSub}</span>}</div>}
                {info.length > 0 && (
                  <dl className={styles.dl}>
                    {info.map((row, i) => <React.Fragment key={i}><dt>{row.label}</dt><dd><InfoValue row={row} item={it} /></dd></React.Fragment>)}
                  </dl>
                )}
                {filled(it.note) && <p className={styles.note}>{it.note}</p>}
                {(filled(it.jump) || links.length > 0) && (
                  <div className={styles.btns}>
                    {filled(it.jump) && <button type="button" className={styles.primary} onClick={jump} data-pmap="jump">{cfg.jumpLabel || T.jump}</button>}
                    {links.map((l, i) => <a key={i} href={l.href} target="_blank" rel="noopener">{l.label || l.href}</a>)}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div>
              <div className={styles.lvHead}>
                <span>
                  {spot
                    ? <>{T.spot(list.length)} <button type="button" className={styles.linkBtn} onClick={() => setSpot(null)}>{filtered ? T.showMatching(view.list.length) : T.showAll(items.length)}</button></>
                    : filtered ? T.matching(view.list.length, items.length) : <>{T.n(items.length)} <em>{T.pick}</em></>}
                </span>
                <SortSelect cfg={cfg} sort={sort} setSort={setSort} T={T} />
              </div>
              {!list.length && <div className={styles.empty}>{T.empty} <button type="button" className={styles.linkBtn} onClick={onReset}>{T.resetFilters}</button></div>}
              <div className={styles.lvGrid} role="list" aria-label={T.list}>
                {list.map((x) => <div role="listitem" key={x.id}><Card x={x} cfg={cfg} T={T} big onClick={() => pick(x.id, 'list')} /></div>)}
              </div>
            </div>
          )}
        </aside>
      </div>
      {zoomed && cur && (
        <div className={styles.zoom} role="group" aria-label={T.zoomLabel(it.title)} onClick={() => setZoomed(false)} data-pmap="zoom">
          <img src={cur.src} alt={cur.cap ? `${it.title}, ${cur.cap}` : it.title} onClick={(e) => { e.stopPropagation(); step(1) }} />
          {n > 1 && <button type="button" className={cx(styles.zoomNav, styles.zoomPrev)} onClick={(e) => { e.stopPropagation(); step(-1) }} aria-label={T.prev}>‹</button>}
          {n > 1 && <button type="button" className={cx(styles.zoomNav, styles.zoomNext)} onClick={(e) => { e.stopPropagation(); step(1) }} aria-label={T.next}>›</button>}
          <button type="button" className={styles.zoomClose} onClick={(e) => { e.stopPropagation(); setZoomed(false) }} aria-label={T.zoomClose}>×</button>
          <div className={styles.zoomCap} data-pmap="zoom-cap">{[it.title, cur.cap, `${Math.min(photo, n - 1) + 1} / ${n}`].filter(Boolean).join(' · ')}</div>
        </div>
      )}
    </dialog>,
    document.body,
  )
}

// ---------------------------------------------------------------- the component
function readSaved(key) {
  try { return typeof window === 'undefined' ? null : JSON.parse(window.sessionStorage.getItem(key) || 'null') } catch (e) { return null }
}

export function PlaceMap(props) {
  const cfg = useMemo(() => normalize(props), [props])
  const T = useMemo(() => makeWords(cfg.locale, cfg.unit, cfg.countLabel), [cfg])
  const cat = useMemo(() => ({ items: cfg.items, byId: Object.fromEntries(cfg.items.map((x) => [x.id, x])), hasMuted: cfg.items.some((x) => x._muted) }), [cfg])
  const [open, setOpen] = useState(null) // { id } · { ids } · {} — the full-screen view
  const show = (o) => setOpen({ ...o, t: Date.now() })
  // Filters and sort are remembered in this tab (sessionStorage): a live reload or a refresh keeps them, a new window
  // starts clean. They are read while the first render runs (documents render in the browser), so nothing saves the
  // defaults over them first.
  const storeKey = `moa.placemap:${typeof location !== 'undefined' ? location.pathname : ''}:${cfg.store}`
  const [flt, setFlt] = useState(() => {
    const saved = readSaved(storeKey)
    const next = {}
    if (saved && saved.f && typeof saved.f === 'object') {
      for (const f of cfg.filters) if (Array.isArray(saved.f[f.id]) && saved.f[f.id].length) next[f.id] = saved.f[f.id].map(String)
    }
    return next
  })
  const [q, setQ] = useState('')
  const [sort, setSort] = useState(() => {
    const saved = readSaved(storeKey)
    return saved && cfg.sorts.some((o) => o.id === saved.sort) ? saved.sort : cfg.defaultSort
  })
  useEffect(() => {
    try { window.sessionStorage.setItem(storeKey, JSON.stringify({ f: flt, sort })) } catch (e) { /* storage full or blocked */ }
  }, [flt, sort, storeKey])

  const view = useView(cfg, flt, q, sort)
  const reset = () => { setFlt({}); setQ('') }
  const title = cfg.title || T.title
  const filtered = view.list.length !== cat.items.length
  const legendShown = cfg.legend.length > 0 || cat.hasMuted || !!cfg.legendNote
  const hint = cfg.hint === false ? '' : [cfg.hint, T.hint, cfg.updated && T.updated(cfg.updated)].filter(Boolean).join(' ')

  return (
    <div className={styles.root} data-pmap="root" style={{ '--pmap-h': `${cfg.height}px` }}>
      {(cfg.filters.length > 0 || cfg.search) && <FilterBar cfg={cfg} view={view} flt={flt} setFlt={setFlt} q={q} setQ={setQ} onReset={reset} T={T} />}
      <div className={styles.wrap} role="region" aria-label={T.region(title)}>
        <MapCanvas cfg={cfg} T={T} items={view.list} byId={cat.byId} selId={null} fitSig={view.sig} onPick={(id) => show({ id })} onCluster={(ids) => show({ ids })} />
        {legendShown && <div className={styles.legend}><Legend cfg={cfg} T={T} hasMuted={cat.hasMuted} note /></div>}
        <button type="button" className={styles.expand} onClick={() => show({})} data-pmap="expand">⤢ {T.expand}</button>
        <CountPill cfg={cfg} view={view} total={cat.items.length} onClick={() => show({})} T={T} />
      </div>
      <div className={styles.lhead}>
        <span>{filtered ? T.matching(view.list.length, cat.items.length) : T.totalLine(cat.items.length)}</span>
        <SortSelect cfg={cfg} sort={sort} setSort={setSort} T={T} />
      </div>
      {!view.list.length && <div className={styles.empty}>{T.empty} <button type="button" className={styles.linkBtn} onClick={reset}>{T.resetFilters}</button></div>}
      <div className={styles.list} role="list" aria-label={T.list}>
        {view.list.map((x) => <div role="listitem" key={x.id} className={styles.li}><Card x={x} cfg={cfg} T={T} onClick={() => show({ id: x.id })} /></div>)}
      </div>
      {hint && <p className={styles.hint}>{hint}</p>}
      {open && typeof document !== 'undefined' && (
        <Explorer key={open.t} cfg={cfg} T={T} cat={cat} view={view} flt={flt} setFlt={setFlt} q={q} setQ={setQ} sort={sort} setSort={setSort}
          onReset={reset} open={open} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}

export default PlaceMap
