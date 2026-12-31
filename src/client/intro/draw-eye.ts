/** The eye is drawn pixel by pixel on a small grid, in a fixed set of colors, like a 16-bit game sprite. */
export const EYE_WIDTH = 96;
export const EYE_HEIGHT = 64;

export interface Pose {
  /** 0 is closed, 1 is open. */
  open: number;
  /** -1 is left, 1 is right. */
  look: number;
}

export type Color = readonly [number, number, number];
const hex = (value: string): Color => [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
export const LID = ["0d2b33", "12414c", "185866", "217384", "2f90a1"].map(hex);
export const WHITE = ["7f8f9c", "aebbc2", "d9dfde", "f6f3ea"].map(hex);
export const IRIS = ["5a2a08", "8f4a0c", "c9740f", "ffa62b", "ffcf6b"].map(hex);
export const LINE = hex("05090b");
export const PUPIL = hex("0a0a0b");
export const SHINE = hex("ffffff");

/** Alternates two neighboring shades, which is how old consoles faked a smooth one. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function shade(colors: readonly Color[], level: number, x: number, y: number): Color {
  const at = Math.max(0, Math.min(1, level)) * (colors.length - 1);
  const step = Math.floor(at + ((BAYER[(y % 4) * 4 + (x % 4)] ?? 0) + 0.5) / 16);
  return colors[Math.min(colors.length - 1, step)] ?? LINE;
}

const MIDDLE_X = (EYE_WIDTH - 1) / 2;
const MIDDLE_Y = 34;
const HALF_WIDTH = 39;

/** How far the lids are from the middle line, at a distance of -1 to 1 from the center. */
function lids(across: number, open: number) {
  const arch = Math.max(0, 1 - across * across);
  const closed = 7 * arch;
  return { top: MIDDLE_Y + closed - (closed + 20 * arch ** 0.8) * open, bottom: MIDDLE_Y + closed + (15 * arch ** 0.9 - closed) * open };
}

/** The top edge of the upper lid. */
const creaseAt = (arch: number) => MIDDLE_Y - 25 * arch ** 0.7 - 2;

function pixel(x: number, y: number, { open, look }: Pose): Color | undefined {
  const across = (x - MIDDLE_X) / HALF_WIDTH;
  if (Math.abs(across) > 1) return undefined;
  const { top, bottom } = lids(across, open);
  const arch = Math.max(0, 1 - across * across);
  if (y > top && y < bottom && bottom - top > 1.5) {
    const eyeX = MIDDLE_X + look * 15;
    const eyeY = MIDDLE_Y - 2;
    const far = Math.hypot(x - eyeX, y - eyeY);
    const shadow = Math.min(1, (y - top) / 7);
    if (Math.hypot(x - eyeX + 5, y - eyeY + 6) < 2.6 || Math.hypot(x - eyeX - 5, y - eyeY - 6) < 1.3) return SHINE;
    if (far < 6.2) return PUPIL;
    if (far < 14.6) {
      const spoke = Math.sin(Math.atan2(y - eyeY, x - eyeX) * 11) * 0.12;
      return shade(IRIS, (0.35 + (y - eyeY) / 26 + (1 - (far - 6) / 9) * 0.35 + spoke) * (0.45 + 0.55 * shadow), x, y);
    }
    if (far < 16) return LINE;
    return shade(WHITE, (0.35 + 0.65 * shadow) * (1 - 0.55 * Math.abs(across) ** 3), x, y);
  }
  // The line where the lids meet the eye, thicker above.
  if (y >= top - 2.4 && y <= top) return LINE;
  if (y >= bottom && y <= bottom + 1.2) return LINE;
  // The upper lid, with a fold, and a thin lower one.
  const crease = creaseAt(arch);
  if (y < top && y > crease) return Math.abs(y - crease - 3) < 0.8 && open < 0.9 ? LID[0] : shade(LID, 0.85 - (Math.abs(across) ** 2) * 0.5 - ((y - crease) / 34) * 0.55, x, y);
  if (y > bottom && y < bottom + 5 * arch) return shade(LID, 0.4 - (y - bottom) / 14, x, y);
  return undefined;
}

/** Below the lid when the eye is closed, above it when open, and out of sight on the way. */
function lashes(open: number): [number, number][] {
  if (open > 0.1 && open < 0.85) return [];
  const down = open < 0.5;
  return [-0.84, -0.66, -0.46, -0.24, 0, 0.24, 0.46, 0.66, 0.84].flatMap((across) => {
    const arch = 1 - across * across;
    const start = down ? lids(across, 0).top + 1 : creaseAt(arch) + 1;
    return Array.from({ length: down ? 9 : 6 }, (_, step): [number, number] => [
      Math.round(MIDDLE_X + across * (HALF_WIDTH + step)),
      Math.round(start + (down ? step : -step)),
    ]);
  });
}

export function drawEye(context: CanvasRenderingContext2D, pose: Pose): void {
  const image = context.createImageData(EYE_WIDTH, EYE_HEIGHT);
  const put = (x: number, y: number, color: Color) => {
    if (x >= 0 && x < EYE_WIDTH && y >= 0 && y < EYE_HEIGHT) image.data.set([...color, 255], (y * EYE_WIDTH + x) * 4);
  };
  for (let y = 0; y < EYE_HEIGHT; y++) {
    for (let x = 0; x < EYE_WIDTH; x++) {
      const color = pixel(x, y, pose);
      if (color) put(x, y, color);
    }
  }
  for (const [x, y] of lashes(pose.open)) {
    put(x, y, LID[4] ?? LINE);
    put(x + 1, y, LID[2] ?? LINE);
  }
  context.putImageData(image, 0, 0);
}

const STEPS: readonly (Pose & { until: number })[] = [
  { until: 0, open: 0, look: 0 },
  { until: 550, open: 1, look: 0 },
  { until: 800, open: 1, look: 0 },
  { until: 980, open: 1, look: -1 },
  { until: 1450, open: 1, look: -1 },
  { until: 1720, open: 1, look: 1 },
  { until: 2200, open: 1, look: 1 },
  { until: 2380, open: 1, look: 0 },
  { until: 2800, open: 1, look: 0 },
];
export const OPENING_MS = STEPS.at(-1)?.until ?? 0;

/** Opens, looks left, looks right, then looks straight ahead. */
export function poseAt(ms: number): Pose {
  const next = STEPS.findIndex(({ until }) => ms < until);
  const to = STEPS[next];
  const from = STEPS[next - 1];
  if (!to || !from) return ms <= 0 ? { open: 0, look: 0 } : { open: 1, look: 0 };
  const part = (ms - from.until) / (to.until - from.until);
  return { open: from.open + (to.open - from.open) * part, look: from.look + (to.look - from.look) * part };
}
