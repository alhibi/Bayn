import type { MoodKey, PoseKey } from '../../shared/types';

export type Expression =
  | 'neutral'
  | 'soft'
  | 'smile'
  | 'happy'
  | 'sleepy'
  | 'surprised'
  | 'thinking'
  | 'sad';

export interface ArmPose {
  /** shoulder angle: 0 hangs down, positive swings forward/right */
  s: number;
  /** elbow bend relative to the upper arm */
  e: number;
}

export interface LegPose {
  /** hip angle: 0 is straight down */
  h: number;
  /** knee bend relative to the thigh */
  k: number;
}

export interface PoseFrame {
  hipY: number;
  hipX: number;
  lean: number;
  headTilt: number;
  armL: ArmPose;
  armR: ArmPose;
  legL: LegPose;
  legR: LegPose;
  expression: Expression;
  book: boolean;
  cup: boolean;
  hairSway: number;
  bob: number;
}

export const POSE_LABELS: Record<PoseKey, string> = {
  idle: 'Standing',
  stand: 'Standing',
  walk: 'Walking',
  sit: 'Sitting',
  read: 'Reading',
  relax: 'Relaxing',
  cook: 'Cooking',
  sleep: 'Resting',
  greet: 'Greeting',
  wave: 'Waving',
  react: 'Reacting',
  celebrate: 'Celebrating',
  affection: 'Close',
  receive: 'Receiving',
};

const base: PoseFrame = {
  hipY: 0.5,
  hipX: 0,
  lean: 0.02,
  headTilt: 0,
  armL: { s: -0.14, e: -0.08 },
  armR: { s: 0.14, e: -0.08 },
  legL: { h: -0.035, k: 0.02 },
  legR: { h: 0.035, k: 0.02 },
  expression: 'soft',
  book: false,
  cup: false,
  hairSway: 0,
  bob: 0,
};

function seated(seatHeight: number): PoseFrame {
  const hip = Math.max(0.36, Math.min(0.56, seatHeight || 0.44));
  return {
    ...base,
    hipY: hip,
    lean: 0.06,
    armL: { s: 0.42, e: -0.95 },
    armR: { s: 0.42, e: -0.95 },
    legL: { h: -1.12, k: 1.02 },
    legR: { h: 1.12, k: -1.02 },
    expression: 'soft',
  };
}

export function poseFor(
  key: PoseKey,
  time: number,
  seatHeight = 0.44,
  expression?: Expression,
): PoseFrame {
  const breath = Math.sin(time * 1.7);
  const frame: PoseFrame = { ...base, bob: breath * 0.0035 };

  switch (key) {
    case 'idle':
    case 'stand':
      frame.armL = { s: -0.16 + breath * 0.015, e: -0.1 };
      frame.armR = { s: 0.16 - breath * 0.015, e: -0.1 };
      frame.lean = 0.02;
      frame.headTilt = 0.015 * Math.sin(time * 0.6);
      break;
    case 'walk': {
      const cycle = time * Math.PI * 2 * 1.5;
      const swing = Math.sin(cycle);
      frame.hipY = 0.495 + Math.abs(Math.cos(cycle)) * 0.006;
      frame.legL = { h: -swing * 0.48, k: Math.max(0, swing) * 0.35 };
      frame.legR = { h: swing * 0.48, k: Math.max(0, -swing) * 0.35 };
      frame.armL = { s: swing * 0.35, e: -0.22 };
      frame.armR = { s: -swing * 0.35, e: -0.22 };
      frame.lean = 0.07;
      frame.headTilt = -0.01;
      break;
    }
    case 'sit':
      Object.assign(frame, seated(seatHeight));
      break;
    case 'read': {
      Object.assign(frame, seated(seatHeight));
      frame.book = true;
      frame.armL = { s: 0.68, e: -1.5 };
      frame.armR = { s: 0.68, e: -1.5 };
      frame.headTilt = 0.05 + Math.sin(time * 0.5) * 0.01;
      frame.expression = expression ?? 'soft';
      break;
    }
    case 'relax': {
      Object.assign(frame, seated(seatHeight));
      frame.lean = -0.1;
      frame.armL = { s: -0.5, e: -0.1 };
      frame.armR = { s: 0.5, e: -0.1 };
      frame.legL = { h: -1.28, k: 1.1 };
      frame.legR = { h: 1.22, k: -1.05 };
      break;
    }
    case 'cook': {
      frame.hipY = 0.5;
      frame.lean = 0.13;
      const stir = Math.sin(time * 2.4);
      frame.armL = { s: 0.72, e: -0.9 };
      frame.armR = { s: 0.8 + stir * 0.08, e: -0.75 };
      frame.cup = false;
      break;
    }
    case 'sleep': {
      Object.assign(frame, seated(seatHeight));
      frame.lean = -0.16;
      frame.headTilt = 0.2;
      frame.armL = { s: 0.2, e: -0.55 };
      frame.armR = { s: 0.2, e: -0.55 };
      frame.legL = { h: -1.35, k: 1.25 };
      frame.legR = { h: 1.35, k: -1.25 };
      frame.expression = 'sleepy';
      break;
    }
    case 'greet': {
      const lift = 0.5 + Math.sin(time * 3.2) * 0.5;
      frame.armR = { s: 1.5 + lift * 0.6, e: -0.5 };
      frame.armL = { s: -0.18, e: -0.12 };
      frame.expression = 'happy';
      frame.headTilt = -0.04;
      break;
    }
    case 'wave': {
      const wave = Math.sin(time * 8) * 0.22;
      frame.armR = { s: 2.45 + wave, e: -0.35 };
      frame.armL = { s: -0.2, e: -0.15 };
      frame.expression = 'smile';
      frame.headTilt = -0.05;
      break;
    }
    case 'react': {
      frame.armL = { s: 0.95, e: -1.6 };
      frame.armR = { s: 0.95, e: -1.6 };
      frame.expression = 'surprised';
      frame.hipY = 0.497;
      break;
    }
    case 'celebrate': {
      const bounce = Math.abs(Math.sin(time * 4));
      frame.hipY = 0.5 + bounce * 0.012;
      frame.armL = { s: -2.6, e: -0.3 };
      frame.armR = { s: 2.6, e: -0.3 };
      frame.expression = 'happy';
      frame.headTilt = Math.sin(time * 4) * 0.05;
      break;
    }
    case 'affection': {
      frame.lean = 0.09;
      frame.armL = { s: 1.15, e: -0.75 };
      frame.armR = { s: 1.15, e: -0.75 };
      frame.expression = 'smile';
      frame.headTilt = 0.06;
      break;
    }
    case 'receive': {
      frame.armL = { s: 0.9, e: -1.35 };
      frame.armR = { s: 0.9, e: -1.35 };
      frame.expression = 'surprised';
      frame.lean = 0.05;
      break;
    }
    default:
      break;
  }

  if (expression) frame.expression = expression;
  return frame;
}

export function lerpPose(a: PoseFrame, b: PoseFrame, t: number): PoseFrame {
  const mix = (x: number, y: number) => x + (y - x) * t;
  return {
    hipY: mix(a.hipY, b.hipY),
    hipX: mix(a.hipX, b.hipX),
    lean: mix(a.lean, b.lean),
    headTilt: mix(a.headTilt, b.headTilt),
    armL: { s: mix(a.armL.s, b.armL.s), e: mix(a.armL.e, b.armL.e) },
    armR: { s: mix(a.armR.s, b.armR.s), e: mix(a.armR.e, b.armR.e) },
    legL: { h: mix(a.legL.h, b.legL.h), k: mix(a.legL.k, b.legL.k) },
    legR: { h: mix(a.legR.h, b.legR.h), k: mix(a.legR.k, b.legR.k) },
    expression: t > 0.55 ? b.expression : a.expression,
    book: t > 0.5 ? b.book : a.book,
    cup: t > 0.5 ? b.cup : a.cup,
    hairSway: mix(a.hairSway, b.hairSway),
    bob: mix(a.bob, b.bob),
  };
}

export function expressionForMood(mood: MoodKey | null | undefined): Expression {
  switch (mood) {
    case 'happy':
      return 'smile';
    case 'calm':
      return 'soft';
    case 'excited':
      return 'happy';
    case 'tired':
      return 'sleepy';
    case 'missing':
      return 'soft';
    case 'distracted':
      return 'thinking';
    case 'overwhelmed':
      return 'sad';
    case 'quiet':
      return 'soft';
    default:
      return 'soft';
  }
}

export function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}
