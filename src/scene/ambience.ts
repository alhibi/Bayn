import * as THREE from 'three';

/**
 * The apartment follows the real solar day. Rather than a manual "night mode",
 * sunrise and sunset are derived from the day of the year, and every light in
 * the scene interpolates between a handful of keyframes placed around those
 * two events. This is what makes the same room feel different at 8am and 9pm.
 */
export type DayPhase =
  | 'dawn'
  | 'morning'
  | 'midday'
  | 'afternoon'
  | 'dusk'
  | 'night'
  | 'deepNight';

export interface Ambience {
  phase: DayPhase;
  hour: number;
  sunrise: number;
  sunset: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  sunAzimuth: number;
  sunElevation: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  ambientColor: THREE.Color;
  ambientIntensity: number;
  fillColor: THREE.Color;
  fillIntensity: number;
  /** multiplier for the point lights inside the apartment */
  lamp: number;
  /** emissive intensity of bulbs and shades */
  lampGlow: number;
  windowColor: THREE.Color;
  /** brightness of the card behind each pane, 0..1 */
  window: number;
  skyTint: THREE.Color;
  exposure: number;
  /** density of the dust in the light, 0..1 */
  dust: number;
}

interface Stop {
  h: number;
  phase: DayPhase;
  sun: string;
  sunI: number;
  az: number;
  el: number;
  sky: string;
  ground: string;
  hemiI: number;
  amb: string;
  ambI: number;
  fill: string;
  fillI: number;
  lamp: number;
  glow: number;
  window: string;
  windowI: number;
  skyTint: string;
  exposure: number;
  dust: number;
}

/**
 * A simple but honest daylight model for the northern hemisphere: the day is
 * shortest around the winter solstice and longest around the summer one.
 * The apartment is lit by the viewer's own local clock, which is the light in
 * their window, not a hard-coded timezone.
 */
export function solarDay(date: Date): { sunrise: number; sunset: number; daylight: number } {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((date.getTime() - start) / 86_400_000);
  const daylight = 12 + 3.6 * Math.sin((2 * Math.PI * (dayOfYear - 80)) / 365);
  return {
    daylight,
    sunrise: 12 - daylight / 2,
    sunset: 12 + daylight / 2,
  };
}

function hourOf(date: Date): number {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

export function phaseAt(date: Date): DayPhase {
  const { sunrise, sunset } = solarDay(date);
  const hour = hourOf(date);
  if (hour >= sunrise - 1.6 && hour < sunrise + 0.6) return 'dawn';
  if (hour >= sunrise + 0.6 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 15) return 'midday';
  if (hour >= 15 && hour < sunset - 1.1) return 'afternoon';
  if (hour >= sunset - 1.1 && hour < sunset + 0.9) return 'dusk';
  if (hour >= sunset + 0.9 && hour < sunset + 2.7) return 'night';
  return 'deepNight';
}

const RAW_STOPS: Omit<Stop, 'h'>[] = [
  {
    phase: 'deepNight',
    sun: '#93aacb',
    sunI: 0.34,
    az: 205,
    el: 44,
    sky: '#26313f',
    ground: '#0e0c0b',
    hemiI: 0.22,
    amb: '#151c25',
    ambI: 0.27,
    fill: '#4e6580',
    fillI: 0.18,
    lamp: 1.26,
    glow: 1.4,
    window: '#21334a',
    windowI: 0.5,
    skyTint: '#39465a',
    exposure: 0.94,
    dust: 0.05,
  },
  {
    phase: 'dawn',
    sun: '#ff9d68',
    sunI: 0.9,
    az: 118,
    el: 8,
    sky: '#6b5563',
    ground: '#2a1f1b',
    hemiI: 0.42,
    amb: '#4a2f30',
    ambI: 0.34,
    fill: '#7b8ba6',
    fillI: 0.3,
    lamp: 0.82,
    glow: 0.95,
    window: '#f6b78c',
    windowI: 0.92,
    skyTint: '#e0a9a0',
    exposure: 1.0,
    dust: 0.34,
  },
  {
    phase: 'morning',
    sun: '#ffd7a4',
    sunI: 2.2,
    az: 96,
    el: 27,
    sky: '#b9c6cf',
    ground: '#4a3a2c',
    hemiI: 0.6,
    amb: '#6b5a4a',
    ambI: 0.44,
    fill: '#a9c3dd',
    fillI: 0.45,
    lamp: 0.24,
    glow: 0.55,
    window: '#fff0d6',
    windowI: 1,
    skyTint: '#f4eee3',
    exposure: 1.06,
    dust: 0.55,
  },
  {
    phase: 'midday',
    sun: '#fff6e6',
    sunI: 2.9,
    az: 52,
    el: 58,
    sky: '#cfe0ea',
    ground: '#5c4a38',
    hemiI: 0.7,
    amb: '#7a6a58',
    ambI: 0.5,
    fill: '#bcd6ee',
    fillI: 0.55,
    lamp: 0.12,
    glow: 0.4,
    window: '#ffffff',
    windowI: 1,
    skyTint: '#ffffff',
    exposure: 1.08,
    dust: 0.38,
  },
  {
    phase: 'afternoon',
    sun: '#ffe3b6',
    sunI: 2.4,
    az: 18,
    el: 35,
    sky: '#c9cdc4',
    ground: '#5a4534',
    hemiI: 0.62,
    amb: '#75604b',
    ambI: 0.46,
    fill: '#b6c8dd',
    fillI: 0.42,
    lamp: 0.22,
    glow: 0.5,
    window: '#ffefcf',
    windowI: 1,
    skyTint: '#f6e6cf',
    exposure: 1.07,
    dust: 0.6,
  },
  {
    phase: 'dusk',
    sun: '#ff9f6b',
    sunI: 1.5,
    az: -22,
    el: 9,
    sky: '#8a6a63',
    ground: '#3a2a22',
    hemiI: 0.45,
    amb: '#6b4a3a',
    ambI: 0.4,
    fill: '#8090b0',
    fillI: 0.28,
    lamp: 0.86,
    glow: 1.05,
    window: '#ffc9a0',
    windowI: 0.96,
    skyTint: '#e0a785',
    exposure: 1.04,
    dust: 0.44,
  },
  {
    phase: 'night',
    sun: '#9db4d6',
    sunI: 0.3,
    az: -58,
    el: 42,
    sky: '#2c3948',
    ground: '#12100e',
    hemiI: 0.26,
    amb: '#1a2028',
    ambI: 0.3,
    fill: '#6d87a8',
    fillI: 0.2,
    lamp: 1.16,
    glow: 1.32,
    window: '#2b3f58',
    windowI: 0.55,
    skyTint: '#46536a',
    exposure: 0.96,
    dust: 0.1,
  },
];

function stopsFor(date: Date): Stop[] {
  const { sunrise, sunset } = solarDay(date);
  const offsets = [
    sunrise - 2.2,
    sunrise - 0.9,
    sunrise + 0.9,
    sunrise + (sunset - sunrise) / 2,
    sunset - 2,
    sunset - 0.6,
    sunset + 0.9,
    sunset + 2.6,
  ];
  const base: Stop[] = RAW_STOPS.map((stop, index) => ({ ...stop, h: offsets[index] }));
  const first = base[0];
  const last = base[base.length - 1];
  return [{ ...last, h: last.h - 24 }, ...base, { ...first, h: first.h + 24 }];
}

const toColor = (value: string) => new THREE.Color(value);

function mixColor(from: THREE.Color, to: THREE.Color, a: number): THREE.Color {
  return from.clone().lerp(to, a);
}

export function ambienceAt(date: Date): Ambience {
  const stops = stopsFor(date);
  const hour = hourOf(date);
  let index = 0;
  while (index < stops.length - 2 && stops[index + 1].h <= hour) index += 1;
  const from = stops[index];
  const to = stops[index + 1];
  const span = Math.max(0.001, to.h - from.h);
  const raw = Math.min(1, Math.max(0, (hour - from.h) / span));
  // Smoothstep keeps the transitions from feeling like a lighting desk.
  const a = raw * raw * (3 - 2 * raw);
  const lerp = (x: number, y: number) => x + (y - x) * a;
  const { sunrise, sunset } = solarDay(date);

  return {
    phase: phaseAt(date),
    hour,
    sunrise,
    sunset,
    sunColor: mixColor(toColor(from.sun), toColor(to.sun), a),
    sunIntensity: lerp(from.sunI, to.sunI),
    sunAzimuth: THREE.MathUtils.degToRad(lerp(from.az, to.az)),
    sunElevation: THREE.MathUtils.degToRad(lerp(from.el, to.el)),
    hemiSky: mixColor(toColor(from.sky), toColor(to.sky), a),
    hemiGround: mixColor(toColor(from.ground), toColor(to.ground), a),
    hemiIntensity: lerp(from.hemiI, to.hemiI),
    ambientColor: mixColor(toColor(from.amb), toColor(to.amb), a),
    ambientIntensity: lerp(from.ambI, to.ambI),
    fillColor: mixColor(toColor(from.fill), toColor(to.fill), a),
    fillIntensity: lerp(from.fillI, to.fillI),
    lamp: lerp(from.lamp, to.lamp),
    lampGlow: lerp(from.glow, to.glow),
    windowColor: mixColor(toColor(from.window), toColor(to.window), a),
    window: lerp(from.windowI, to.windowI),
    skyTint: mixColor(toColor(from.skyTint), toColor(to.skyTint), a),
    exposure: lerp(from.exposure, to.exposure),
    dust: lerp(from.dust, to.dust),
  };
}

export function cloneAmbience(value: Ambience): Ambience {
  return {
    ...value,
    sunColor: value.sunColor.clone(),
    hemiSky: value.hemiSky.clone(),
    hemiGround: value.hemiGround.clone(),
    ambientColor: value.ambientColor.clone(),
    fillColor: value.fillColor.clone(),
    windowColor: value.windowColor.clone(),
    skyTint: value.skyTint.clone(),
  };
}

/** Ease `from` towards `to` in place; colors are lerped, numbers are mixed. */
export function lerpAmbience(from: Ambience, to: Ambience, alpha: number): void {
  from.sunColor.lerp(to.sunColor, alpha);
  from.hemiSky.lerp(to.hemiSky, alpha);
  from.hemiGround.lerp(to.hemiGround, alpha);
  from.ambientColor.lerp(to.ambientColor, alpha);
  from.fillColor.lerp(to.fillColor, alpha);
  from.windowColor.lerp(to.windowColor, alpha);
  from.skyTint.lerp(to.skyTint, alpha);
  from.phase = to.phase;
  from.hour = to.hour;
  from.sunrise = to.sunrise;
  from.sunset = to.sunset;
  const mix = (a: number, b: number) => a + (b - a) * alpha;
  from.sunIntensity = mix(from.sunIntensity, to.sunIntensity);
  from.sunAzimuth = mix(from.sunAzimuth, to.sunAzimuth);
  from.sunElevation = mix(from.sunElevation, to.sunElevation);
  from.hemiIntensity = mix(from.hemiIntensity, to.hemiIntensity);
  from.ambientIntensity = mix(from.ambientIntensity, to.ambientIntensity);
  from.fillIntensity = mix(from.fillIntensity, to.fillIntensity);
  from.lamp = mix(from.lamp, to.lamp);
  from.lampGlow = mix(from.lampGlow, to.lampGlow);
  from.window = mix(from.window, to.window);
  from.exposure = mix(from.exposure, to.exposure);
  from.dust = mix(from.dust, to.dust);
}
