import { useEffect, useState } from 'react';

function pad(n) {
  return String(n).padStart(2, '0');
}

function getTimezoneLabel() {
  let timeZone = 'UTC';
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    /* ignore */
  }

  const offsetMin = -new Date().getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const oh = Math.floor(abs / 60);
  const om = abs % 60;
  const gmt =
    om === 0 ? `GMT${sign}${oh}` : `GMT${sign}${oh}:${pad(om)}`;

  return `(${gmt}, ${timeZone})`;
}

export default function Clock() {
  const [now, setNow] = useState(() => new Date());
  const [tz] = useState(() => getTimezoneLabel());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const h = pad(now.getHours());
  const m = pad(now.getMinutes());
  const s = pad(now.getSeconds());

  return (
    <header className="clock">
      <time dateTime={now.toISOString()} className="clock-time">
        {h}:{m}:{s}
      </time>
      <span className="clock-tz">{tz}</span>
    </header>
  );
}
