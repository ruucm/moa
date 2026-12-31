'use client'

// <Calendar> — a month grid with the page's events in it, and the same events as a dated list under the grid.
// An event is a day or a range (a bar across the days). A plan whose dates hang on one day — a launch, a first
// treatment, a filming day — names that day as an anchor and gives its events as distances from it; the reader
// can then move the anchor and see every date follow. The page supplies the events, the kinds (the legend) and
// the anchors as data; nothing here knows the domain. Dates are whole days, free of time zones (calendar-dates.mjs).
// Props and live examples: projects/guide/calendar.mdx (/p/guide/calendar).
import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { byStart, holidayMap, localToday, monthBounds, monthOf, monthParts, monthWeeks, partsOf, placeEvent, toDay, toMonth, toText, weekBars } from './calendar-dates.mjs'
import styles from './calendar.module.css'

const cx = (...names) => names.filter(Boolean).join(' ')
const LONGEST = 36 // months
const TONES = new Set(['accent', 'info', 'success', 'warning', 'danger', 'muted'])

// 「과」 follows a final consonant, 「와」 a vowel: 설날과 겹침 · 설 연휴와 겹침.
const withKo = (name) => { const code = name.charCodeAt(name.length - 1) - 0xac00; return `${name}${code >= 0 && code <= 11171 && code % 28 === 0 ? '와' : '과'}` }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WORDS = {
  en: {
    calendar: 'Calendar', prev: 'Previous month', next: 'Next month', today: 'Today',
    days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    longDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    month: (y, m) => `${MONTHS[m - 1]} ${y}`,
    date: (p, year) => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][p.dow]}, ${MONTHS[p.m - 1].slice(0, 3)} ${p.d}${p.y === year ? '' : `, ${p.y}`}`,
    length: (n) => `${n} days`, done: 'Done', tentative: 'Tentative', off: (name) => `Falls on ${name}`, weekend: ['Sunday', 'Saturday'],
    none: 'Nothing this month.', anchor: 'Move the date', earlier: 'A week earlier', later: 'A week later', reset: 'Back to the plan',
    tooEarly: (d) => `The earliest date is ${d}.`, tooLate: (d) => `The latest date is ${d}.`, preview: 'The other dates move with it. Only this screen changes; nothing is saved.',
    problem: 'Dates that could not be read', cut: (n) => `The events span more than ${n} months; only the first ${n} are shown.`,
  },
  ko: {
    calendar: '달력', prev: '이전 달', next: '다음 달', today: '오늘',
    days: ['일', '월', '화', '수', '목', '금', '토'],
    longDays: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
    month: (y, m) => `${y}년 ${m}월`,
    date: (p, year) => `${p.y === year ? '' : `${p.y}년 `}${p.m}월 ${p.d}일 (${'일월화수목금토'[p.dow]})`,
    length: (n) => `${n}일간`, done: '완료', tentative: '미확정', off: (name) => `${withKo(String(name))} 겹침`, weekend: ['일요일', '토요일'],
    none: '이 달에는 일정이 없습니다.', anchor: '날짜 옮겨 보기', earlier: '1주 앞으로', later: '1주 뒤로', reset: '처음 계획으로',
    tooEarly: (d) => `${d}보다 앞으로는 옮길 수 없습니다.`, tooLate: (d) => `${d}보다 뒤로는 옮길 수 없습니다.`, preview: '나머지 날짜가 함께 움직입니다. 이 화면에서만 바뀌고 저장되지 않습니다.',
    problem: '읽지 못한 날짜', cut: (n) => `일정이 ${n}개월을 넘어 처음 ${n}개월만 보입니다.`,
  },
}

export function Calendar({ title, events = [], kinds = [], anchors = [], start, end, month, view = 'month', holidays, weekStart = 0, today, locale = 'en', note, id }) {
  const words = WORDS[locale] || WORDS.en
  const uid = useId().replace(/:/g, '')
  const base = id || `cal-${uid}`
  const root = useRef(null)
  const first = Number(weekStart) === 1 ? 1 : 0

  const planned = useMemo(() => Object.fromEntries(anchors.map((a) => [a.id, toDay(a.date)]).filter(([, day]) => day != null)), [anchors])
  const [moved, setMoved] = useState({})
  const at = useMemo(() => ({ ...planned, ...moved }), [planned, moved])
  const [said, setSaid] = useState('')

  const { items, problems } = useMemo(() => {
    const items = []
    const problems = anchors.filter((a) => toDay(a.date) == null).map((a) => `${a.label ?? a.id}: ${a.date}`)
    events.forEach((event, order) => {
      const placed = placeEvent(event, at)
      if (placed.problem) problems.push(`${event.title ?? '?'}: ${placed.problem}`)
      else items.push({ ...event, start: placed.start, end: placed.end, order, key: `${base}-${order}` })
    })
    return { items: items.sort(byStart), problems }
  }, [events, anchors, at, base])

  const off = useMemo(() => holidayMap(holidays), [holidays])
  const kindOf = useMemo(() => new Map(kinds.map((k) => [k.id, { ...k, tone: TONES.has(k.tone) ? k.tone : 'muted' }])), [kinds])

  // The day changes while a page stays open: look again at midnight and when the tab comes back.
  const [now, setNow] = useState(() => toDay(today) ?? localToday())
  useEffect(() => {
    if (toDay(today) != null) { setNow(toDay(today)); return undefined }
    let timer
    const look = () => {
      setNow(localToday())
      clearTimeout(timer)
      const next = new Date(); next.setHours(24, 0, 1, 0)
      timer = setTimeout(look, next - Date.now())
    }
    look()
    document.addEventListener('visibilitychange', look)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', look) }
  }, [today])

  // The months run from the first event to the last. `start` and `end` only widen that: an event is never cut off.
  const { months, cut } = useMemo(() => {
    const marks = [toMonth(start), toMonth(end), ...items.flatMap((x) => [monthOf(x.start), monthOf(x.end)])].filter((x) => x != null)
    const from = marks.length ? Math.min(...marks) : monthOf(now)
    const count = marks.length ? Math.max(...marks) - from + 1 : 1
    return { months: Array.from({ length: Math.min(count, LONGEST) }, (_, i) => from + i), cut: count > LONGEST }
  }, [start, end, items, now])
  const [chosen, setChosen] = useState(null)
  const clamp = (index) => Math.min(Math.max(index, months[0]), months.at(-1))
  // It opens on today's month — or on `month`, while today is still before it.
  const index = clamp(chosen ?? Math.max(monthOf(now), toMonth(month) ?? -Infinity))
  const paged = view !== 'all' && months.length > 1

  const [picked, setPicked] = useState(null)
  const pick = (key) => {
    setPicked(key)
    const row = root.current?.querySelector(`[data-cal="month"]:not([hidden]) [data-cal-item="${CSS.escape(key)}"]`)
    row?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  const move = (anchor, day) => {
    const min = toDay(anchor.min)
    const max = toDay(anchor.max)
    const label = (d) => words.date(partsOf(d), partsOf(planned[anchor.id]).y)
    let to = day
    let message = ''
    if (min != null && to < min) { to = min; message = [words.tooEarly(label(min)), anchor.minNote].filter(Boolean).join(' ') }
    if (max != null && to > max) { to = max; message = [words.tooLate(label(max)), anchor.maxNote].filter(Boolean).join(' ') }
    setMoved((m) => { const next = { ...m, [anchor.id]: to }; if (to === planned[anchor.id]) delete next[anchor.id]; return next })
    setSaid(message)
    setChosen(monthOf(to))
  }

  const isOff = (day) => off.has(day) || [0, 6].includes(partsOf(day).dow)
  const offName = (day) => off.get(day) ?? words.weekend[partsOf(day).dow === 0 ? 0 : 1]
  const range = (event, year) => (event.start === event.end
    ? words.date(partsOf(event.start), year)
    : `${words.date(partsOf(event.start), year)} – ${words.date(partsOf(event.end), year)}`)

  const nav = monthParts(index)
  return (
    <section ref={root} className={styles.root} data-cal="root" aria-label={title || words.calendar} id={id}>
      {title && <p className={styles.title}>{title}</p>}

      {anchors.filter((a) => planned[a.id] != null).map((anchor) => {
        const day = at[anchor.id]
        const isMoved = moved[anchor.id] != null
        return (
          <fieldset key={anchor.id} className={styles.anchor} data-cal="anchor">
            <legend className={styles.anchorName}>{anchor.label ?? anchor.id}</legend>
            <div className={styles.anchorRow}>
              <button type="button" className={styles.button} data-cal="earlier" onClick={() => move(anchor, day - 7)}>{words.earlier}</button>
              <input type="date" className={styles.date} data-cal="date" aria-label={`${anchor.label ?? anchor.id} — ${words.anchor}`} value={toText(day)} min={anchor.min} max={anchor.max}
                onChange={(e) => { const next = toDay(e.target.value); if (next != null) move(anchor, next) }} />
              <button type="button" className={styles.button} data-cal="later" onClick={() => move(anchor, day + 7)}>{words.later}</button>
              {isMoved && <button type="button" className={cx(styles.button, styles.reset)} data-cal="reset" onClick={() => move(anchor, planned[anchor.id])}>{words.reset}</button>}
            </div>
            <p className={styles.hint}>{anchor.note ?? words.preview}</p>
          </fieldset>
        )
      })}
      <p className={cx(styles.said, !said && styles.quiet)} role="status" data-cal="said">{said}</p>

      <div className={styles.bar}>
        {paged && (
          <div className={styles.nav}>
            <button type="button" className={styles.step} data-cal="prev" aria-label={words.prev} disabled={index <= months[0]} onClick={() => setChosen(index - 1)}><span aria-hidden="true">‹</span></button>
            <strong className={styles.month} data-cal="now" aria-live="polite">{words.month(nav.y, nav.m)}</strong>
            <button type="button" className={styles.step} data-cal="next" aria-label={words.next} disabled={index >= months.at(-1)} onClick={() => setChosen(index + 1)}><span aria-hidden="true">›</span></button>
            {months.includes(monthOf(now)) && <button type="button" className={styles.button} data-cal="today" disabled={index === monthOf(now)} onClick={() => setChosen(monthOf(now))}>{words.today}</button>}
          </div>
        )}
        {kinds.length > 0 && (
          <ul className={styles.legend}>
            {[...kindOf.values()].map((k) => <li key={k.id}><span className={cx(styles.swatch, styles[k.tone], k.solid && styles.solid)} aria-hidden="true" />{k.label}</li>)}
          </ul>
        )}
      </div>

      {months.map((shown) => {
        const { y, m } = monthParts(shown)
        const bounds = monthBounds(shown)
        const here = items.filter((x) => x.start <= bounds.last && x.end >= bounds.first)
        const hidden = paged && shown !== index
        return (
          <div key={shown} className={styles.page} data-cal="month" data-cal-month={toText(bounds.first).slice(0, 7)} hidden={hidden}>
            <p className={cx(styles.pageName, paged && styles.printOnly)}>{words.month(y, m)}</p>
            <table className={styles.table}>
              <caption className={styles.sr}>{words.month(y, m)}</caption>
              <thead>
                <tr>{Array.from({ length: 7 }, (_, i) => (i + first) % 7).map((dow) => (
                  <th key={dow} scope="col" abbr={words.longDays[dow]} className={cx(dow === 0 && styles.sun, dow === 6 && styles.sat)}>{words.days[dow]}</th>
                ))}</tr>
              </thead>
              <tbody>
                {monthWeeks(shown, first).map((week) => {
                  const bars = weekBars(week, here, bounds.first, bounds.last)
                  return (
                    <tr key={week[0]} className={week.some((day) => day >= bounds.first && day <= bounds.last && off.has(day)) ? styles.tall : undefined}>
                      {week.map((day, col) => {
                        if (day < bounds.first || day > bounds.last) return <td key={day} className={styles.out} />
                        const p = partsOf(day)
                        const cover = bars.filter((bar) => bar.col <= col && col < bar.col + bar.span)
                        const lanes = cover.length ? Math.max(...cover.map((bar) => bar.lane)) + 1 : 0
                        return (
                          <td key={day} data-cal-day={toText(day)} aria-current={day === now ? 'date' : undefined}
                            className={cx((p.dow === 0 || off.has(day)) && styles.sun, p.dow === 6 && !off.has(day) && styles.sat, day === now && styles.now)}>
                            <div className={styles.dayHead}><span className={styles.num}>{p.d}</span>{off.has(day) && <span className={styles.holiday}>{off.get(day)}</span>}{day === now && <span className={styles.sr}>{words.today}</span>}</div>
                            {Array.from({ length: lanes }, (_, lane) => {
                              const bar = cover.find((b) => b.lane === lane && b.col === col)
                              if (!bar) return <div key={lane} className={styles.gap} aria-hidden="true" />
                              const { event } = bar
                              const kind = kindOf.get(event.kind)
                              return (
                                <button key={lane} type="button" data-cal="event" style={{ '--span': bar.span, '--line': col === 0 ? '0px' : '1px' }} aria-label={`${event.title}, ${range(event, y)}`} title={event.title}
                                  className={cx(styles.event, styles[kind?.tone ?? 'muted'], kind?.solid && styles.solid, event.tentative && styles.tentative, event.done && styles.done, !bar.opens && styles.fromBefore, !bar.closes && styles.goesOn, picked === event.key && styles.on)}
                                  onClick={() => pick(event.key)}>
                                  {event.done && <span aria-hidden="true">✓ </span>}
                                  <span className={event.short ? styles.full : undefined}>{event.title}</span>
                                  {event.short && <span className={styles.short}>{event.short}</span>}
                                </button>
                              )
                            })}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {here.length === 0 ? <p className={styles.none}>{words.none}</p> : (
              <ol className={styles.list} data-cal="list">
                {here.map((event) => {
                  const kind = kindOf.get(event.kind)
                  const length = event.end - event.start + 1
                  return (
                    <li key={event.key} data-cal-item={event.key} tabIndex={-1} className={cx(styles.item, picked === event.key && styles.itemOn)}>
                      <div className={styles.when}>
                        <time dateTime={toText(event.start)}>{range(event, y)}</time>
                        {(length > 1 || event.time) && <span className={styles.length}>{[length > 1 && words.length(length), event.time].filter(Boolean).join(' · ')}</span>}
                      </div>
                      <div className={styles.what}>
                        <p className={styles.name}>
                          <span className={cx(styles.swatch, styles[kind?.tone ?? 'muted'], kind?.solid && styles.solid)} aria-hidden="true" />
                          <b>{event.title}</b>
                          {kind && <span className={styles.kind}>{kind.label}</span>}
                          {event.done && <span className={cx(styles.mark, styles.markDone)}>{words.done}</span>}
                          {event.tentative && !event.done && <span className={styles.mark}>{words.tentative}</span>}
                          {event.workday && isOff(event.start) && <span className={cx(styles.mark, styles.markOff)} data-cal="off">{words.off(offName(event.start))}</span>}
                        </p>
                        {event.detail && <div className={styles.detail}>{event.detail}</div>}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        )
      })}
      {cut && <p className={styles.problem} role="alert" data-cal="cut">{words.cut(LONGEST)}</p>}
      {problems.length > 0 && <p className={styles.problem} role="alert" data-cal="problem">{words.problem}: {problems.join(' · ')}</p>}
      {note && <p className={styles.note}>{note}</p>}
    </section>
  )
}
