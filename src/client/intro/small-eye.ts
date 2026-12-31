import { IRIS, LID, LINE, PUPIL, shade, SHINE, WHITE, type Color } from "./draw-eye";
import type { Mood } from "./mood";

/** The logo: the eye of the opening screen, redrawn for a small size. */
export const SMALL_WIDTH = 36;
export const SMALL_HEIGHT = 24;

export interface Gaze {
  /** In pixels of the sprite, from the middle. */
  x: number;
  y: number;
  open: boolean;
  mood: Mood;
}
interface Face {
  /** Height of the upper lid's opening, in pixels. */
  lid: number;
  pupil: number;
  iris: readonly Color[];
}
const CROSS_IRIS = [[70, 8, 8], [122, 18, 14], [178, 38, 22], [226, 82, 38], [255, 150, 80]] as const;
const FACES: Readonly<Record<Mood, Face>> = {
  calm: { lid: 8, pupil: 2.9, iris: IRIS },
  excited: { lid: 9.8, pupil: 4.3, iris: IRIS },
  surprised: { lid: 9.8, pupil: 1.9, iris: IRIS },
  sleepy: { lid: 0.5, pupil: 2.9, iris: IRIS },
  asleep: { lid: 0, pupil: 2.9, iris: IRIS },
  angry: { lid: 8, pupil: 2.2, iris: CROSS_IRIS },
};
/** The pixels of a letter z, as x and y. */
const Z = [[0, 0], [1, 0], [2, 0], [3, 0], [2, 1], [1, 2], [0, 3], [1, 3], [2, 3], [3, 3]] as const;
const MOST_X = 7;
const MOST_Y = 3;
const NEAR = 160;

/** Where to look for something dx and dy away. It turns fully once that is far enough. */
export function gazeAt(dx: number, dy: number): Pick<Gaze, "x" | "y"> {
  const far = Math.hypot(dx, dy);
  const reach = far === 0 ? 0 : Math.min(1, far / NEAR) / far;
  // Adding 0 turns -0 into 0.
  return { x: Math.round(dx * reach * MOST_X) + 0, y: Math.round(dy * reach * MOST_Y) + 0 };
}

export function smallPixel(x: number, y: number, gaze: Gaze): Color | undefined {
  const [middleX, middleY] = [17.5, 13];
  const across = (x - middleX) / 17.5;
  const arch = Math.max(0, 1 - across * across);
  const crease = middleY - 11.5 * arch ** 0.75;
  const bottom = middleY + 9 * arch ** 0.9;
  const face = FACES[gaze.mood];
  const open = gaze.open && gaze.mood !== "asleep";
  // An angry lid is a straight line, lower on the side of the nose.
  const frown = gaze.mood === "angry" ? middleY - 3.5 - across * 4.5 : -Infinity;
  const top = open ? Math.min(bottom - 1.5, Math.max(frown, middleY - face.lid * arch ** 0.8)) : bottom - 1.5;
  if (y > top && y < bottom) {
    const [dx, dy] = [x - middleX - gaze.x, y - middleY - gaze.y];
    const far = Math.hypot(dx, dy);
    if (dx > -3.6 && dx < -1 && dy > -3.6 && dy < -1) return SHINE;
    if (gaze.mood === "excited" && dx > 1 && dx < 3 && dy > 1 && dy < 3) return SHINE;
    if (far < face.pupil) return PUPIL;
    if (far < 6.2) return shade(face.iris, 0.55 + dy / 12, x, y);
    if (far < 7) return LINE;
    return shade(WHITE, 0.4 + (y - top) / 8, x, y);
  }
  if ((y <= top && y > top - (gaze.mood === "angry" ? 2.6 : 1.6)) || (y >= bottom && y < bottom + 1)) return LINE;
  if (y < top && y > crease) return shade(LID, 0.95 - (y - crease) / (open ? 8 : 26), x, y);
  return undefined;
}

export function drawSmallEye(context: CanvasRenderingContext2D, gaze: Gaze, snore = 0): void {
  const image = context.createImageData(SMALL_WIDTH, SMALL_HEIGHT);
  for (let y = 0; y < SMALL_HEIGHT; y++) {
    for (let x = 0; x < SMALL_WIDTH; x++) {
      const color = smallPixel(x, y, gaze);
      if (color) image.data.set([...color, 255], (y * SMALL_WIDTH + x) * 4);
    }
  }
  // A small letter z floats up from a sleeping eye.
  if (gaze.mood === "asleep") {
    for (const [x, y] of Z) image.data.set([...(LID[4] ?? LINE), 255], ((y + 3 - snore) * SMALL_WIDTH + x + 29 + snore) * 4);
  }
  context.putImageData(image, 0, 0);
}
