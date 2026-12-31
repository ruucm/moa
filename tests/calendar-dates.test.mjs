import test from 'node:test'
import assert from 'node:assert/strict'
import { byStart, holidayMap, KR_YEARS, localToday, monthBounds, monthOf, monthParts, monthWeeks, partsOf, placeEvent, toDay, toMonth, toText, weekBars } from '../components/report/calendar-dates.mjs'

test('dates that exist are read and written back; dates that do not are refused', () => {
  for (const text of ['1970-01-01', '2024-02-29', '2026-12-31', '2027-01-01', '2028-02-29', '2100-02-28']) assert.equal(toText(toDay(text)), text)
  for (const text of ['2027-02-29', '2100-02-29', '2027-02-30', '2027-04-31', '2027-13-01', '2027-00-10', '2027-1-3', '27-01-03', '2027/01/03', '', null, undefined, 'tomorrow']) assert.equal(toDay(text), null, String(text))
  assert.equal(partsOf(toDay('1970-01-01')).dow, 4)
  assert.equal(partsOf(toDay('2027-01-13')).dow, 3) // a Wednesday
  assert.equal(partsOf(toDay('1969-12-31')).dow, 3)
})

test('every month from 2024 to 2032 has the right days on the right weekdays, for a week from Sunday or Monday', () => {
  for (let index = 2024 * 12; index < 2033 * 12; index++) {
    const { y, m } = monthParts(index)
    const length = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const { first, last } = monthBounds(index)
    assert.equal(last - first + 1, length)
    assert.equal(monthOf(first), index)
    assert.equal(monthOf(last), index)
    for (const weekStart of [0, 1]) {
      const weeks = monthWeeks(index, weekStart)
      const days = weeks.flat()
      assert.ok(weeks.length >= 4 && weeks.length <= 6)
      for (const week of weeks) assert.deepEqual(week.map((day) => partsOf(day).dow), Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7))
      for (let i = 1; i < days.length; i++) assert.equal(days[i], days[i - 1] + 1)
      assert.deepEqual(days.filter((day) => monthOf(day) === index).map((day) => partsOf(day).d), Array.from({ length }, (_, i) => i + 1))
      assert.ok(weeks[0].includes(first) && weeks.at(-1).includes(last))
    }
  }
  assert.equal(toMonth('2027-01'), 2027 * 12)
  assert.equal(toMonth('2026-12-31'), 2026 * 12 + 11)
  assert.equal(toMonth('2027-13'), null)
})

test("today is the device's own calendar day", () => {
  assert.equal(toText(localToday(new Date(2026, 11, 31, 0, 0, 1))), '2026-12-31')
  assert.equal(toText(localToday(new Date(2026, 11, 31, 23, 59, 59))), '2026-12-31')
})

test('an event is a day, a range, or a distance from an anchor — and a date that cannot be read is reported', () => {
  const at = (event, anchors) => { const r = placeEvent(event, anchors); return r.problem ? r : [toText(r.start), toText(r.end)] }
  assert.deepEqual(at({ date: '2027-01-13' }), ['2027-01-13', '2027-01-13'])
  assert.deepEqual(at({ start: '2026-12-30', end: '2027-02-24' }), ['2026-12-30', '2027-02-24'])
  assert.deepEqual(at({ date: '2027-02-27', days: 3 }), ['2027-02-27', '2027-03-01'])
  const anchors = { first: toDay('2027-01-13') }
  assert.deepEqual(at({ from: 'first' }, anchors), ['2027-01-13', '2027-01-13'])
  assert.deepEqual(at({ from: 'first', day: 21 }, anchors), ['2027-02-03', '2027-02-03'])
  assert.deepEqual(at({ from: 'first', day: 42 }, anchors), ['2027-02-24', '2027-02-24'])
  assert.deepEqual(at({ from: 'first', day: -14, days: 14 }, anchors), ['2026-12-30', '2027-01-12'])
  // A range can begin on a fixed day and end a distance from the anchor, and the other way round.
  assert.deepEqual(at({ start: '2026-12-30', end: { from: 'first', day: 42 } }, anchors), ['2026-12-30', '2027-02-24'])
  assert.deepEqual(at({ start: { from: 'first', day: -2 }, end: { from: 'first', day: 23 } }, anchors), ['2027-01-11', '2027-02-05'])
  assert.deepEqual(at({ start: { from: 'first' }, end: '2027-01-31' }, anchors), ['2027-01-13', '2027-01-31'])
  for (const bad of [{ start: '2027-02-01', end: { from: 'first' } }, { start: '2027-01-01', end: { from: 'second' } }, { start: '2027-01-01', end: { from: 'first', day: 'x' } }, { date: '2027-02-30' }, { start: '2027-01-05', end: '2027-01-04' }, { start: '2027-01-05', end: 'soon' }, { from: 'second' }, { from: 'first', day: 1.5 }, { from: 'first', days: 0 }, { date: '2027-01-05', days: -1 }, {}]) assert.ok(placeEvent(bad, anchors).problem, JSON.stringify(bad))
})

test('the bars of a month cover each day of each event once, keep one lane a week, and never overlap', () => {
  let seed = 7
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  for (let round = 0; round < 120; round++) {
    const index = 2026 * 12 + random(36)
    const { first, last } = monthBounds(index)
    const events = Array.from({ length: 1 + random(14) }, (_, order) => {
      const start = first - 10 + random(45)
      return { order, start, end: start + (random(3) ? random(4) : random(60)) }
    })
    const covered = new Map(events.map((event) => [event, []]))
    for (const week of monthWeeks(index, random(2))) {
      const taken = new Set()
      for (const bar of weekBars(week, events, first, last)) {
        for (let i = 0; i < bar.span; i++) {
          const day = week[bar.col + i]
          assert.ok(day >= first && day <= last)
          assert.ok(!taken.has(`${bar.lane}:${day}`), 'two bars on one day in one lane')
          taken.add(`${bar.lane}:${day}`)
          covered.get(bar.event).push(day)
        }
        assert.equal(bar.opens, week[bar.col] === bar.event.start)
        assert.equal(bar.closes, week[bar.col + bar.span - 1] === bar.event.end)
      }
    }
    for (const [event, days] of covered) {
      const expected = []
      for (let day = Math.max(first, event.start); day <= Math.min(last, event.end); day++) expected.push(day)
      assert.deepEqual(days, expected)
    }
  }
  assert.deepEqual([{ start: 2, end: 2, order: 0 }, { start: 1, end: 1, order: 1 }, { start: 1, end: 9, order: 2 }].sort(byStart).map((e) => e.order), [2, 1, 0])
})

test('the Korean holidays, counted with the Sundays, are the 72 days each 월력요항 announces', () => {
  const map = holidayMap('kr')
  assert.deepEqual(KR_YEARS, [2026, 2027])
  for (const year of KR_YEARS) {
    let count = 0
    for (let day = toDay(`${year}-01-01`); day <= toDay(`${year}-12-31`); day++) if (map.has(day) || partsOf(day).dow === 0) count++
    assert.equal(count, 72, String(year))
  }
  assert.equal(map.get(toDay('2027-02-07')), '설날')
  assert.equal(map.get(toDay('2027-02-09')), '대체공휴일')
  assert.equal(map.get(toDay('2027-02-10')), undefined)
  // A substitute day is never a weekend.
  for (const [day, name] of map) if (name === '대체공휴일') assert.ok(![0, 6].includes(partsOf(day).dow), toText(day))
  assert.equal(holidayMap(undefined).size, 0)
  assert.equal(holidayMap([{ date: '2027-07-04', name: 'Independence Day' }]).get(toDay('2027-07-04')), 'Independence Day')
})
