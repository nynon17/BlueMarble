import { useEffect, useState } from 'react';
import { getSubsolarPoint } from '../utils/solar.js';
import { formatCoord, getSunInfoLabels } from '../utils/geo.js';

function compute() {
  const sub = getSubsolarPoint(new Date());
  return { sub, labels: getSunInfoLabels(sub) };
}

export default function SunInfo() {
  const [info, setInfo] = useState(() => compute());

  useEffect(() => {
    // Align updates near the top of each minute
    const tick = () => setInfo(compute());
    tick();

    const now = new Date();
    const msToNextMinute =
      (60 - now.getSeconds()) * 1000 - now.getMilliseconds();
    let intervalId = 0;
    const timeoutId = setTimeout(() => {
      tick();
      intervalId = setInterval(tick, 60_000);
    }, msToNextMinute + 50);

    return () => {
      clearTimeout(timeoutId);
      if (intervalId) clearInterval(intervalId);
    };
  }, []);

  const { sub, labels } = info;

  return (
    <footer className="sun-info" aria-live="polite">
      <div className="sun-info-card">
        <span className="sun-info-label">Solar noon</span>
        <span className="sun-info-value">{labels.solarNoon.region}</span>
        <span className="sun-info-detail">
          {labels.solarNoon.detail}
          <br />
          Subsolar {formatCoord(sub.lat, sub.lon)}
        </span>
      </div>
      <div className="sun-info-card">
        <span className="sun-info-label">Sunrise</span>
        <span className="sun-info-value">{labels.sunrise.region}</span>
        <span className="sun-info-detail">
          Dawn terminator · {labels.sunrise.detail}
        </span>
      </div>
      <div className="sun-info-card">
        <span className="sun-info-label">Sunset</span>
        <span className="sun-info-value">{labels.sunset.region}</span>
        <span className="sun-info-detail">
          Dusk terminator · {labels.sunset.detail}
        </span>
      </div>
    </footer>
  );
}
