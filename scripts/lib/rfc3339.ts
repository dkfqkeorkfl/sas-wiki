// RFC 3339 §5.6 의 `date-time` = `full-date "T" full-time`. 소수 초는 선택이고, 오프셋은 `Z` 또는
// `±hh:mm` 이다. 같은 절의 NOTE 에 따라 `T`·`Z` 는 소문자도 허용한다.
//
// 범용 포맷 라이브러리 대신 직접 검사하는 이유: 윤초(초 = 60)가 있는 값에서 시·분 범위와 윤초가 실제로
// 있을 수 있는 날(§5.7)을 함께 보는 구현이 없다. `Date.parse` 는 구현 정의 동작이라 월별 일수·윤초 같은
// RFC 3339 의 값 범위를 보장하지 않으므로 쓰지 않는다.
const RFC3339_DATE_TIME =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})t(?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})(?:\.\d+)?(?:z|(?<sign>[+-])(?<offsetHour>\d{2}):(?<offsetMinute>\d{2}))$/iu

const MINUTES_PER_DAY = 24 * 60
const LAST_MINUTE_OF_DAY = MINUTES_PER_DAY - 1

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return isLeapYear ? 29 : 28
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

interface CalendarDate {
  day: number
  month: number
  year: number
}

// 달력 날짜를 하루 단위로 옮긴다(`dayShift` 는 -1·0·1). 월·연 경계는 `daysInMonth` 로 넘긴다.
function shiftDate({ day, month, year }: CalendarDate, dayShift: number): CalendarDate {
  const shiftedDay = day + dayShift
  if (shiftedDay < 1) {
    const [previousYear, previousMonth] = month === 1 ? [year - 1, 12] : [year, month - 1]
    return {
      day: daysInMonth(previousYear, previousMonth),
      month: previousMonth,
      year: previousYear,
    }
  }
  if (shiftedDay > daysInMonth(year, month)) {
    return month === 12 ? { day: 1, month: 1, year: year + 1 } : { day: 1, month: month + 1, year }
  }
  return { day: shiftedDay, month, year }
}

interface LocalDateTime {
  date: CalendarDate
  hour: number
  minute: number
  offsetMinutes: number
}

// 윤초(초 = 60)는 UTC 로 환산한 시각이 6월 30일 또는 12월 31일의 23:59:60 일 때만 존재할 수 있다
// (RFC 3339 §5.7). 로컬 시각을 UTC 로 환산하면 날짜가 하루 앞뒤로 옮겨질 수 있으므로 날짜도 함께 옮긴다.
// 실제 윤초 이력(어느 해의 6월·12월 말에 있었는가)은 하드코딩하지 않는다.
function isValidLeapSecond({ date, hour, minute, offsetMinutes }: LocalDateTime): boolean {
  const utcMinutesTotal = hour * 60 + minute - offsetMinutes
  const dayShift = Math.floor(utcMinutesTotal / MINUTES_PER_DAY)
  const utcMinutes = utcMinutesTotal - dayShift * MINUTES_PER_DAY
  if (utcMinutes !== LAST_MINUTE_OF_DAY) return false
  const utcDate = shiftDate(date, dayShift)
  return (utcDate.month === 6 && utcDate.day === 30) || (utcDate.month === 12 && utcDate.day === 31)
}

export function isRfc3339DateTime(value: string): boolean {
  const groups = RFC3339_DATE_TIME.exec(value)?.groups
  if (!groups) return false
  const field = (name: string) => Number(groups[name] ?? 0)
  const [year, month, day] = [field('year'), field('month'), field('day')]
  const [hour, minute, second] = [field('hour'), field('minute'), field('second')]
  const [offsetHour, offsetMinute] = [field('offsetHour'), field('offsetMinute')]
  const isDateValid = month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
  const isTimeValid = hour <= 23 && minute <= 59 && second <= 60
  const isOffsetValid = offsetHour <= 23 && offsetMinute <= 59
  if (!isDateValid || !isTimeValid || !isOffsetValid) return false
  if (second < 60) return true
  const offsetSign = groups.sign === '-' ? -1 : 1
  return isValidLeapSecond({
    date: { day, month, year },
    hour,
    minute,
    offsetMinutes: offsetSign * (offsetHour * 60 + offsetMinute),
  })
}
