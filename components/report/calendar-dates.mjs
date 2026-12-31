// Date arithmetic for <Calendar> (calendar.jsx), kept apart so node can test it: tests/calendar-dates.test.mjs.
// A date is a whole number of days since 1970-01-01, counted in UTC. No local time is involved, so a date is the
// same day in every time zone and daylight saving never adds or drops one.

const MS = 86400000

// 'YYYY-MM-DD' → day number, or null when the text is not a real date ('2027-02-30' is not 2 March).
export function toDay(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? '').trim())
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const at = new Date(Date.UTC(y, mo - 1, d))
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) return null
  return Math.round(at.getTime() / MS)
}

export function partsOf(day) {
  const at = new Date(day * MS)
  return { y: at.getUTCFullYear(), m: at.getUTCMonth() + 1, d: at.getUTCDate(), dow: at.getUTCDay() }
}

const two = (n) => String(n).padStart(2, '0')
export function toText(day) {
  const { y, m, d } = partsOf(day)
  return `${y}-${two(m)}-${two(d)}`
}

// The reader's own calendar day, from the clock of the device.
export function localToday(now = new Date()) {
  return toDay(`${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`)
}

// Months are counted as year × 12 + (month − 1), so a year's end needs no special case.
export const monthOf = (day) => { const { y, m } = partsOf(day); return y * 12 + m - 1 }
export const monthParts = (index) => ({ y: Math.floor(index / 12), m: (((index % 12) + 12) % 12) + 1 })
export function monthBounds(index) {
  const { y, m } = monthParts(index)
  const first = Math.round(Date.UTC(y, m - 1, 1) / MS)
  const last = Math.round(Date.UTC(y, m, 1) / MS) - 1
  return { first, last }
}
// 'YYYY-MM' or 'YYYY-MM-DD' → month index, or null.
export function toMonth(text) {
  const value = String(text ?? '').trim()
  const day = toDay(/^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value)
  return day == null ? null : monthOf(day)
}

// The weeks a month touches, each seven day numbers; days outside the month are included.
export function monthWeeks(index, weekStart = 0) {
  const { first, last } = monthBounds(index)
  const lead = (partsOf(first).dow - weekStart + 7) % 7
  const weeks = []
  for (let day = first - lead; day <= last; day += 7) weeks.push(Array.from({ length: 7 }, (_, i) => day + i))
  return weeks
}

// ---------------------------------------------------------------- events
// An event is one day (`date`), a range (`start`–`end`, both included), or a distance from an anchor
// (`from` + `day`, and `days` long). `date`, `start` and `end` are each a 'YYYY-MM-DD' text or a distance from an
// anchor, { from, day } — so a range can begin on a fixed day and end with the plan. `anchors` maps an anchor's id
// to its day number. Returns { start, end } or { problem }: a date that cannot be read is reported, never guessed.
const show = (value) => (value && typeof value === 'object' ? `from: ${value.from}, day: ${value.day ?? 0}` : String(value))
function point(value, anchors) {
  if (value && typeof value === 'object') {
    const base = anchors[value.from]
    const offset = Number(value.day ?? 0)
    return base == null || !Number.isInteger(offset) ? null : base + offset
  }
  return toDay(value)
}
export function placeEvent(event, anchors = {}) {
  const from = event.from != null ? { from: event.from, day: event.day } : event.start ?? event.date
  const start = point(from, anchors)
  if (start == null) return { problem: show(from) }
  if (event.end == null) {
    const length = Number(event.days ?? 1)
    if (!Number.isInteger(length) || length < 1) return { problem: `days: ${event.days}` }
    return { start, end: start + length - 1 }
  }
  const end = point(event.end, anchors)
  if (end == null) return { problem: show(event.end) }
  if (end < start) return { problem: `${toText(start)} – ${toText(end)}` }
  return { start, end }
}

export const byStart = (a, b) => a.start - b.start || b.end - a.end || a.order - b.order

// One week of a month as bars in lanes. Every event keeps one lane through the week and no two events share a
// day in a lane; earlier and longer events take the upper lanes. Bars stop at the month's first and last day.
export function weekBars(week, events, first, last) {
  const from = Math.max(week[0], first)
  const to = Math.min(week[6], last)
  const lanes = []
  return events
    .filter((event) => event.start <= to && event.end >= from)
    .sort(byStart)
    .map((event) => {
      const a = Math.max(event.start, from)
      const b = Math.min(event.end, to)
      let lane = lanes.findIndex((end) => end < a)
      if (lane < 0) lane = lanes.length
      lanes[lane] = b
      return { event, lane, col: a - week[0], span: b - a + 1, opens: a === event.start, closes: b === event.end }
    })
}

// ---------------------------------------------------------------- public holidays in Korea
// 관공서의 공휴일 as the yearly 월력요항 lists them: 2026 and 2027 (the 2027 one was published on 29 June 2026).
// Counted with the Sundays, both years have 72 — the test checks that. Add a year when its 월력요항 is out.
const KR = {
  2026: {
    '01-01': '신정', '02-16': '설 연휴', '02-17': '설날', '02-18': '설 연휴', '03-01': '삼일절', '03-02': '대체공휴일',
    '05-01': '노동절', '05-05': '어린이날', '05-24': '부처님오신날', '05-25': '대체공휴일', '06-03': '지방선거', '06-06': '현충일',
    '07-17': '제헌절', '08-15': '광복절', '08-17': '대체공휴일', '09-24': '추석 연휴', '09-25': '추석', '09-26': '추석 연휴',
    '10-03': '개천절', '10-05': '대체공휴일', '10-09': '한글날', '12-25': '성탄절',
  },
  2027: {
    '01-01': '신정', '02-06': '설 연휴', '02-07': '설날', '02-08': '설 연휴', '02-09': '대체공휴일', '03-01': '삼일절',
    '05-01': '노동절', '05-03': '대체공휴일', '05-05': '어린이날', '05-13': '부처님오신날', '06-06': '현충일',
    '07-17': '제헌절', '07-19': '대체공휴일', '08-15': '광복절', '08-16': '대체공휴일', '09-14': '추석 연휴', '09-15': '추석', '09-16': '추석 연휴',
    '10-03': '개천절', '10-04': '대체공휴일', '10-09': '한글날', '10-11': '대체공휴일', '12-25': '성탄절', '12-27': '대체공휴일',
  },
}
export const KR_YEARS = Object.keys(KR).map(Number)

// `holidays`: 'kr', a list of { date, name }, or nothing. Returns a Map of day number → name.
export function holidayMap(holidays) {
  const map = new Map()
  const put = (text, name) => { const day = toDay(text); if (day != null) map.set(day, name) }
  if (holidays === 'kr') for (const [year, days] of Object.entries(KR)) for (const [md, name] of Object.entries(days)) put(`${year}-${md}`, name)
  else if (Array.isArray(holidays)) for (const one of holidays) put(one.date, one.name)
  return map
}
