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
    keyDates: 'Key dates', agenda: 'Agenda',
    stamp: (p) => MONTHS[p.m - 1].slice(0, 3),
    cardDate: (p) => `${MONTHS[p.m - 1].slice(0, 3)} ${p.d}`,
    relative: (n) => {
      const days = `${Math.abs(n)} ${Math.abs(n) === 1 ? 'day' : 'days'}`
      return n > 0 ? `In ${days}` : `${days} ago`
    },
    week: ' wk',
    calendar: 'Calendar', prev: 'Previous month', next: 'Next month', today: 'Today',
    days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    longDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    month: (y, m) => <>{MONTHS[m - 1]} <span>{y}</span></>,
    date: (p, year) => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][p.dow]}, ${MONTHS[p.m - 1].slice(0, 3)} ${p.d}${p.y === year ? '' : `, ${p.y}`}`,
    length: (n) => `${n} days`, done: 'Done', tentative: 'Tentative', off: (name) => `Falls on ${name}`, weekend: ['Sunday', 'Saturday'],
    none: 'Nothing this month.', anchor: 'Move the date', earlier: 'A week earlier', later: 'A week later', reset: 'Back to the plan',
    tooEarly: (d) => `The earliest date is ${d}.`, tooLate: (d) => `The latest date is ${d}.`, preview: 'The other dates move with it. Only this screen changes; nothing is saved.',
    problem: 'Dates that could not be read', cut: (n) => `The events span more than ${n} months; only the first ${n} are shown.`,
  },
  ko: {
    keyDates: '주요 일정', agenda: '일정 상세',
    stamp: (p) => `${p.m}월`,
    cardDate: (p) => <>{p.m}<small>월</small> {p.d}<small>일</small></>,
    relative: (n) => `${Math.abs(n)}일 ${n > 0 ? '후' : '전'}`,
    week: '주',
    calendar: '달력', prev: '이전 달', next: '다음 달', today: '오늘',
    days: ['일', '월', '화', '수', '목', '금', '토'],
    longDays: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
    month: (y, m) => <><span>{y}년</span> {m}월</>,
    date: (p, year) => `${p.y === year ? '' : `${p.y}년 `}${p.m}월 ${p.d}일 (${'일월화수목금토'[p.dow]})`,
    length: (n) => `${n}일간`, done: '완료', tentative: '미확정', off: (name) => `${withKo(String(name))} 겹침`, weekend: ['일요일', '토요일'],
    none: '이 달에는 일정이 없습니다.', anchor: '날짜 옮겨 보기', earlier: '1주 앞으로', later: '1주 뒤로', reset: '처음 계획으로',
    tooEarly: (d) => `${d}보다 앞으로는 옮길 수 없습니다.`, tooLate: (d) => `${d}보다 뒤로는 옮길 수 없습니다.`, preview: '나머지 날짜가 함께 움직입니다. 이 화면에서만 바뀌고 저장되지 않습니다.',
    problem: '읽지 못한 날짜', cut: (n) => `일정이 ${n}개월을 넘어 처음 ${n}개월만 보입니다.`,
  },
}

// Keep the longest runs underneath appointments. Each group still uses the same week packing,
// but has its own track height. A track occupies that height even in cells without a button.
function tracks(week, events, bounds) {
  const lanes = []
  for (const bar of weekBars(week, events, bounds.first, bounds.last)) {
    if (!lanes[bar.lane]) lanes[bar.lane] = []
    lanes[bar.lane][bar.col] = bar
  }
  return lanes
}

function KeyDates({ items, kindOf, words, now, range, pick }) {
  const days = items.filter((x) => x.start === x.end)
  const periods = items.filter((x) => x.start !== x.end)
  const year = partsOf(items[0].start).y
  const mixedYears = items.some((x) => partsOf(x.end).y !== year)
  return (
    <div className={styles.highlights} data-cal="highlights" role="group" aria-label={words.keyDates}>
      {days.length > 0 && (
        <div className={styles.cards}>
          {days.map((event) => {
            const p = partsOf(event.start)
            const relative = event.start === now ? words.today : words.relative(event.start - now)
            const status = event.done ? words.done : event.tentative ? words.tentative : null
            return (
              <button type="button" key={event.key} data-cal="highlight" className={cx(styles.card, styles[kindOf.get(event.kind)?.tone ?? 'muted'])}
                aria-label={[event.title, words.date(p), relative, status].filter(Boolean).join(', ')} onClick={() => pick(event)}>
                <span className={styles.cardName}>{event.title}</span>
                <time dateTime={toText(event.start)} className={styles.cardDate}>
                  {mixedYears && <span>{p.y}</span>}
                  <b>{words.cardDate(p)}</b>
                  <span>({words.days[p.dow]})</span>
                </time>
                <span className={styles.cardMeta}><b>{relative}</b>{status && <span>{status}</span>}</span>
              </button>
            )
          })}
        </div>
      )}
      {periods.map((event) => (
        <button key={event.key} type="button" data-cal="highlight" className={cx(styles.period, styles[kindOf.get(event.kind)?.tone ?? 'muted'])} onClick={() => pick(event)}>
          <b>{event.title}</b>
          <span className={styles.periodDates}>{range(event, mixedYears ? undefined : year)}</span>
          <span className={styles.cardMeta}>{words.length(event.end - event.start + 1)}{(event.done || event.tentative) && <span>{event.done ? words.done : words.tentative}</span>}</span>
        </button>
      ))}
    </div>
  )
}

export function Calendar({ title, highlights = true, events = [], kinds = [], anchors = [], start, end, month, view = 'month', holidays, weekStart = 0, today, locale = 'en', note, id }) {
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

  const featured = highlights ? items.filter((event) => months.includes(monthOf(event.start)) &&
    (Array.isArray(highlights) ? highlights.includes(event.kind) : kindOf.get(event.kind)?.solid)) : []

  const [picked, setPicked] = useState(null)
  const pick = (event, shown = monthOf(event.start)) => {
    if (paged && shown !== index) setChosen(shown)
    setPicked({ key: event.key, shown })
  }

  // Wait for the chosen month to be unhidden before moving focus. In view="all" a range
  // can have several rows; a grid button targets the list directly under its own week.
  useEffect(() => {
    if (!picked) return
    const ym = toText(monthBounds(picked.shown).first).slice(0, 7)
    const row = root.current?.querySelector(`[data-cal-month="${ym}"] [data-cal-item="${CSS.escape(picked.key)}"]`)
    row?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [picked])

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
    <section ref={root} lang={words === WORDS.ko ? 'ko' : 'en'} className={styles.root} data-cal="root" aria-label={title || words.calendar} id={id}>
      {(title || featured.length > 0) && (
        <div className={styles.head}>
          <p className={styles.title}>{title || words.keyDates}</p>
          <time className={styles.today} data-cal="today-date" dateTime={toText(now)}>{words.today} <b>{words.date(partsOf(now))}</b></time>
        </div>
      )}
      {featured.length > 0 && <KeyDates items={featured} kindOf={kindOf} words={words} now={now} range={range} pick={pick} />}

      {anchors.filter((a) => planned[a.id] != null).map((anchor) => {
        const day = at[anchor.id]
        const isMoved = moved[anchor.id] != null
        return (
          <fieldset key={anchor.id} className={styles.anchor} data-cal="anchor">
            <legend className={styles.sr}>{anchor.label ?? anchor.id}</legend>
            <div className={styles.anchorName}>
              <b aria-hidden="true">{anchor.label ?? anchor.id}</b>
              {isMoved && <button type="button" className={styles.reset} data-cal="reset" onClick={() => move(anchor, planned[anchor.id])}>{words.reset}</button>}
            </div>
            <div className={styles.anchorRow}>
              <button type="button" data-cal="earlier" aria-label={words.earlier} onClick={() => move(anchor, day - 7)}>
                <span className={styles.fullWeek}>{words.earlier}</span><span className={styles.briefWeek}>−1{words.week}</span>
              </button>
              <input type="date" className={styles.date} data-cal="date" aria-label={`${anchor.label ?? anchor.id} — ${words.anchor}`} value={toText(day)} min={anchor.min} max={anchor.max}
                onChange={(e) => { const next = toDay(e.target.value); if (next != null) move(anchor, next) }} />
              <button type="button" data-cal="later" aria-label={words.later} onClick={() => move(anchor, day + 7)}>
                <span className={styles.fullWeek}>{words.later}</span><span className={styles.briefWeek}>+1{words.week}</span>
              </button>
            </div>
            <p className={styles.hint}>{anchor.note ?? words.preview}</p>
          </fieldset>
        )
      })}
      <p className={cx(styles.said, !said && styles.quiet)} role="status" data-cal="said">{said}</p>

      {paged && (
        <div className={styles.nav}>
          <strong className={styles.month} data-cal="now" aria-live="polite">{words.month(nav.y, nav.m)}</strong>
          {months.includes(monthOf(now)) && <button type="button" className={styles.button} data-cal="today" disabled={index === monthOf(now)} onClick={() => setChosen(monthOf(now))}>{words.today}</button>}
          <button type="button" className={styles.step} data-cal="prev" aria-label={words.prev} disabled={index <= months[0]} onClick={() => setChosen(index - 1)}><span aria-hidden="true">‹</span></button>
          <button type="button" className={styles.step} data-cal="next" aria-label={words.next} disabled={index >= months.at(-1)} onClick={() => setChosen(index + 1)}><span aria-hidden="true">›</span></button>
        </div>
      )}
      {kinds.length > 0 && (
        <ul className={styles.legend}>
          {[...kindOf.values()].map((k) => <li key={k.id}><span className={cx(styles.swatch, styles[k.tone], k.solid && styles.solid)} aria-hidden="true" />{k.label}</li>)}
        </ul>
      )}

      {months.map((shown) => {
        const { y, m } = monthParts(shown)
        const bounds = monthBounds(shown)
        const here = items.filter((x) => x.start <= bounds.last && x.end >= bounds.first)
        const hidden = paged && shown !== index
        const long = (event) => event.end - event.start >= 6 && !kindOf.get(event.kind)?.solid
        const foreground = here.filter((event) => !long(event))
        const background = here.filter(long)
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
                  const front = tracks(week, foreground, bounds)
                  const lanes = [...front, ...tracks(week, background, bounds)]
                  return (
                    <tr key={week[0]} className={week.some((day) => day >= bounds.first && day <= bounds.last && off.has(day)) ? styles.tall : undefined}>
                      {week.map((day, col) => {
                        if (day < bounds.first || day > bounds.last) return <td key={day} />
                        const p = partsOf(day)
                        return (
                          <td key={day} data-cal-day={toText(day)} aria-current={day === now ? 'date' : undefined}
                            className={cx((p.dow === 0 || off.has(day)) && styles.sun, p.dow === 6 && !off.has(day) && styles.sat, day === now && styles.now)}>
                            <div className={styles.dayHead}><span className={styles.num}>{p.d}</span>{off.has(day) && <span className={styles.holiday} title={off.get(day)}>{off.get(day)}</span>}{day === now && <span className={styles.sr}>{words.today}</span>}</div>
                            {lanes.map((lane, i) => {
                              const bar = lane[col]
                              const track = cx(styles.track, i >= front.length && styles.run)
                              if (!bar) return <div key={i} className={track} aria-hidden="true" />
                              const { event } = bar
                              const kind = kindOf.get(event.kind)
                              return (
                                <div key={i} className={track}>
                                  <button type="button" data-cal="event" style={{ '--span': bar.span }} aria-label={`${event.title}, ${range(event, y)}`} title={event.title}
                                    className={cx(styles.event, bar.span === 1 && styles.single, styles[kind?.tone ?? 'muted'], kind?.solid && styles.solid, event.tentative && styles.tentative, event.done && styles.done, !bar.opens && styles.fromBefore, !bar.closes && styles.goesOn, picked?.key === event.key && styles.on)}
                                    onClick={() => pick(event, shown)}>
                                    {event.done && <span aria-hidden="true">✓ </span>}
                                    <span className={event.short ? styles.full : undefined}>{event.title}</span>
                                    {event.short && <span className={styles.short}>{event.short}</span>}
                                  </button>
                                </div>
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
              <ol className={styles.list} data-cal="list" aria-label={words.agenda}>
                {here.map((event) => {
                  const kind = kindOf.get(event.kind)
                  const length = event.end - event.start + 1
                  const p = partsOf(event.start)
                  return (
                    <li key={event.key} data-cal-item={event.key} tabIndex={-1}
                      className={cx(styles.item, styles[kind?.tone ?? 'muted'], kind?.solid && styles.important, picked?.key === event.key && styles.itemOn)}>
                      <div className={styles.stamp} aria-hidden="true">{words.stamp(p)}<b>{p.d}</b></div>
                      <div className={styles.what}>
                        <p className={styles.name}>
                          <b>{event.title}</b>
                          {kind && <span className={styles.kind}>{kind.label}</span>}
                          {event.done && <span className={cx(styles.mark, styles.markDone)}>{words.done}</span>}
                          {event.tentative && !event.done && <span className={styles.mark}>{words.tentative}</span>}
                          {event.workday && isOff(event.start) && <span className={cx(styles.mark, styles.markOff)} data-cal="off">{words.off(offName(event.start))}</span>}
                        </p>
                        <div className={styles.when}>
                          <time dateTime={toText(event.start)}>{range(event, y)}</time>
                          {(length > 1 || event.time) && <span>{[length > 1 && words.length(length), event.time].filter(Boolean).join(' · ')}</span>}
                        </div>
                      </div>
                      {event.detail && <div className={styles.detail}>{event.detail}</div>}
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
