import { useEffect, useState } from 'react'
import * as SunCalc from 'suncalc'
import { resolveUserCountry } from '../utils/location.js'

function pad(n) {
  return String(n).padStart(2, '0')
}

function formatHm(date) {
  if (!date || Number.isNaN(date.getTime())) return '--:--'
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function getTimezoneLabel() {
  let timeZone = 'UTC'
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    /* ignore */
  }

  const offsetMin = -new Date().getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMin)
  const oh = Math.floor(abs / 60)
  const om = abs % 60
  const gmt = om === 0 ? `GMT${sign}${oh}` : `GMT${sign}${oh}:${pad(om)}`

  return `(${gmt}, ${timeZone})`
}

function computeSunTimes(lat, lon, when = new Date()) {
  try {
    const times = SunCalc.getTimes(when, lat, lon)
    return {
      sunrise: times.sunrise,
      sunset: times.sunset,
      dayKey: `${when.getFullYear()}-${when.getMonth()}-${when.getDate()}`,
    }
  } catch (err) {
    console.warn('[Clock] SunCalc failed', err)
    return { sunrise: null, sunset: null, dayKey: null }
  }
}

function msUntilLocalMidnight() {
  const now = new Date()
  const next = new Date(now)
  next.setHours(24, 0, 5, 0)
  return Math.max(1000, next.getTime() - now.getTime())
}

function SunsetIcon() {
  return (
    <svg
      className="sun-event-icon"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* Horizon */}
      <path d="M3 16h18" />
      {/* Sun disc resting on horizon */}
      <path d="M8 16a4 4 0 0 1 8 0" />
      {/* Down chevron */}
      <path d="M12 9v4" />
      <path d="M9.5 11.5 12 14l2.5-2.5" />
      {/* Soft rays */}
      <path d="M12 5v1.2" />
      <path d="M6.5 8.2l.9.9" />
      <path d="M17.5 8.2l-.9.9" />
    </svg>
  )
}

function SunriseIcon() {
  return (
    <svg
      className="sun-event-icon"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 18h18" />
      <path d="M8 18a4 4 0 0 1 8 0" />
      {/* Up chevron */}
      <path d="M12 14V10" />
      <path d="M9.5 12.5 12 10l2.5 2.5" />
      <path d="M12 6v1.2" />
      <path d="M6.5 9.2l.9.9" />
      <path d="M17.5 9.2l-.9.9" />
    </svg>
  )
}

export default function Clock() {
  const [now, setNow] = useState(() => new Date())
  const [tz] = useState(() => getTimezoneLabel())
  const [sun, setSun] = useState({ sunrise: null, sunset: null, label: null })

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    let cancelled = false
    let midnightTimer = 0

    const applyFor = (lat, lon, name) => {
      if (cancelled) return
      const t = computeSunTimes(lat, lon)
      setSun({
        sunrise: t.sunrise,
        sunset: t.sunset,
        label: name || null,
      })
    }

    const scheduleMidnightRefresh = (lat, lon, name) => {
      clearTimeout(midnightTimer)
      midnightTimer = setTimeout(() => {
        applyFor(lat, lon, name)
        scheduleMidnightRefresh(lat, lon, name)
      }, msUntilLocalMidnight())
    }

    resolveUserCountry()
      .then((country) => {
        if (cancelled || !country) return
        applyFor(country.lat, country.lon, country.name)
        scheduleMidnightRefresh(country.lat, country.lon, country.name)
      })
      .catch((err) => {
        console.warn('[Clock] location for sun times failed', err)
      })

    return () => {
      cancelled = true
      clearTimeout(midnightTimer)
    }
  }, [])

  const h = pad(now.getHours())
  const m = pad(now.getMinutes())
  const s = pad(now.getSeconds())

  const sunsetStr = formatHm(sun.sunset)
  const sunriseStr = formatHm(sun.sunrise)

  return (
    <header className="clock-bar" aria-label="Local time and sun events">
      <div className="sun-event sun-event--sunset" title={sun.label ? `Sunset · ${sun.label}` : 'Sunset'}>
        <div className="sun-event-row">
          <SunsetIcon />
          <time className="sun-event-time" dateTime={sun.sunset?.toISOString?.()}>
            {sunsetStr}
          </time>
        </div>
        <span className="sun-event-label">Sunset</span>
      </div>

      <div className="clock-center">
        <time dateTime={now.toISOString()} className="clock-time">
          {h}:{m}:{s}
        </time>
        <span className="clock-tz">{tz}</span>
      </div>

      <div className="sun-event sun-event--sunrise" title={sun.label ? `Sunrise · ${sun.label}` : 'Sunrise'}>
        <div className="sun-event-row">
          <SunriseIcon />
          <time className="sun-event-time" dateTime={sun.sunrise?.toISOString?.()}>
            {sunriseStr}
          </time>
        </div>
        <span className="sun-event-label">Sunrise</span>
      </div>
    </header>
  )
}
