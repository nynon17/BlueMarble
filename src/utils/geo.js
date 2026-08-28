import { normalizeLon } from './solar.js';

/**
 * Coarse longitude → region bands for ambient sun-info display.
 * Not precise geopolitics — approximate for solar noon / terminator labels.
 */
const REGIONS = [
  { lon: -170, name: 'Central Pacific', detail: 'near International Date Line' },
  { lon: -155, name: 'Hawaii', detail: 'Central Pacific' },
  { lon: -140, name: 'Eastern Pacific', detail: 'open ocean' },
  { lon: -120, name: 'Western North America', detail: 'California / Baja' },
  { lon: -105, name: 'Central North America', detail: 'Rockies / Mexico' },
  { lon: -90, name: 'Central Americas', detail: 'Gulf / Central America' },
  { lon: -75, name: 'Eastern North America', detail: 'US East Coast / Andes north' },
  { lon: -60, name: 'South America (east)', detail: 'Brazil / Caribbean edge' },
  { lon: -45, name: 'Western Atlantic', detail: 'mid-Atlantic' },
  { lon: -30, name: 'Eastern Atlantic', detail: 'near Azores / open ocean' },
  { lon: -15, name: 'West Africa / Iberia', detail: 'Canaries / Morocco / Portugal' },
  { lon: 0, name: 'Western Europe / West Africa', detail: 'UK / France / Ghana belt' },
  { lon: 15, name: 'Central Europe / Central Africa', detail: 'Germany / Italy / Chad' },
  { lon: 30, name: 'Eastern Europe / East Africa', detail: 'Greece / Egypt / Kenya' },
  { lon: 45, name: 'Middle East / Horn of Africa', detail: 'Saudi Arabia / Somalia' },
  { lon: 60, name: 'Central Asia / Arabian Sea', detail: 'Iran / Uzbekistan / Arabian Sea' },
  { lon: 75, name: 'South Asia', detail: 'India / Pakistan / Indian Ocean' },
  { lon: 90, name: 'Bay of Bengal / SE Asia west', detail: 'Bangladesh / Myanmar' },
  { lon: 105, name: 'Southeast Asia', detail: 'Thailand / Vietnam / Indonesia' },
  { lon: 120, name: 'East Asia / Philippines', detail: 'China coast / Philippines' },
  { lon: 135, name: 'Japan / Western Pacific', detail: 'Japan / Papua' },
  { lon: 150, name: 'Western Pacific', detail: 'eastern Australia / Coral Sea' },
  { lon: 165, name: 'South Pacific', detail: 'New Zealand / open ocean' },
  { lon: 180, name: 'Central Pacific', detail: 'near International Date Line' },
];

/**
 * Latitude band label for subsolar point context.
 */
function latBand(lat) {
  const a = Math.abs(lat);
  if (a < 8) return 'near the equator';
  if (lat > 0) {
    if (a < 23.5) return 'northern tropics';
    if (a < 40) return 'northern mid-latitudes';
    return 'high northern latitudes';
  }
  if (a < 23.5) return 'southern tropics';
  if (a < 40) return 'southern mid-latitudes';
  return 'high southern latitudes';
}

/** Nearest region band by longitude. */
export function regionAtLongitude(lon) {
  const L = normalizeLon(lon);
  let best = REGIONS[0];
  let bestDist = Infinity;
  for (const r of REGIONS) {
    let d = Math.abs(normalizeLon(r.lon - L));
    if (d > 180) d = 360 - d;
    if (d < bestDist) {
      bestDist = d;
      best = r;
    }
  }
  return best;
}

/**
 * Human-readable labels for solar noon, dawn terminator, dusk terminator.
 * Dawn is ~90° east of subsolar lon; dusk ~90° west (approx for equator).
 */
export function getSunInfoLabels(subsolar) {
  const { lat, lon } = subsolar;
  const noon = regionAtLongitude(lon);
  const dawn = regionAtLongitude(lon + 90);
  const dusk = regionAtLongitude(lon - 90);

  return {
    solarNoon: {
      region: noon.name,
      detail: `${noon.detail} · ${latBand(lat)}`,
      lon,
      lat,
    },
    sunrise: {
      region: dawn.name,
      detail: dawn.detail,
      lon: normalizeLon(lon + 90),
    },
    sunset: {
      region: dusk.name,
      detail: dusk.detail,
      lon: normalizeLon(lon - 90),
    },
  };
}

/** Format lon/lat for display. */
export function formatCoord(lat, lon) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(1)}°${ns}, ${Math.abs(lon).toFixed(1)}°${ew}`;
}
