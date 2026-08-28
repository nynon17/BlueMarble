/**
 * Solar position utilities based on NOAA-style approximations.
 * All angles in degrees unless noted.
 */

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

/** Day of year (1–366) with fractional UTC time of day. */
export function dayOfYearFraction(date = new Date()) {
  const year = date.getUTCFullYear();
  const start = Date.UTC(year, 0, 0);
  const now = date.getTime();
  return (now - start) / 86_400_000;
}

/**
 * Fractional year γ in radians (NOAA).
 * dayOfYear is 1-based with fractional day.
 */
function fractionalYear(dayOfYear) {
  return (2 * Math.PI / 365) * (dayOfYear - 1);
}

/** Equation of time in minutes. */
export function equationOfTime(date = new Date()) {
  const γ = fractionalYear(dayOfYearFraction(date));
  return (
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(γ) -
      0.032077 * Math.sin(γ) -
      0.014615 * Math.cos(2 * γ) -
      0.040849 * Math.sin(2 * γ))
  );
}

/** Solar declination in radians. */
export function solarDeclination(date = new Date()) {
  const γ = fractionalYear(dayOfYearFraction(date));
  return (
    0.006918 -
    0.399912 * Math.cos(γ) +
    0.070257 * Math.sin(γ) -
    0.006758 * Math.cos(2 * γ) +
    0.000907 * Math.sin(2 * γ) -
    0.002697 * Math.cos(3 * γ) +
    0.00148 * Math.sin(3 * γ)
  );
}

/**
 * Subsolar point: lat/lon where the Sun is directly overhead.
 * Longitude is geographic degrees, east positive, range [-180, 180).
 */
export function getSubsolarPoint(date = new Date()) {
  const decl = solarDeclination(date);
  const eqTime = equationOfTime(date);

  const minutes =
    date.getUTCHours() * 60 +
    date.getUTCMinutes() +
    date.getUTCSeconds() / 60 +
    date.getUTCMilliseconds() / 60_000;

  // Solar noon at Greenwich is near 12:00 adjusted by EoT.
  // Subsolar longitude: 15° per hour west of the meridian at solar noon.
  let lon = -((minutes - 720) / 4) - eqTime / 4;
  lon = ((lon + 180) % 360 + 360) % 360 - 180;

  const lat = decl * RAD;
  return { lat, lon, decl, eqTime };
}

/**
 * Unit sun direction in Earth-centered coordinates matching Three.js
 * SphereGeometry UV convention (texture u=0 at lon=-180 / seam at -X,
 * u=0.5 at lon=0 facing +X for common Blue Marble layouts).
 *
 * We use: +X = lon 0° (prime meridian), +Y = north, +Z = lon -90° (west).
 * Position on sphere: (cos(lat)*cos(lon), sin(lat), -cos(lat)*sin(lon))
 */
export function getSunDirection(date = new Date()) {
  const { lat, lon } = getSubsolarPoint(date);
  const φ = lat * DEG;
  const λ = lon * DEG;
  const x = Math.cos(φ) * Math.cos(λ);
  const y = Math.sin(φ);
  const z = -Math.cos(φ) * Math.sin(λ);
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len, lat, lon };
}

/** Normalize longitude to [-180, 180). */
export function normalizeLon(lon) {
  return ((lon + 180) % 360 + 360) % 360 - 180;
}
