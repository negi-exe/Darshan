import { IRIS, LID, LINE, PUPIL, shade, SHINE, WHITE, type Color } from "./draw-eye";

/** The logo: the eye of the opening screen, redrawn for a small size. */
export const SMALL_WIDTH = 36;
export const SMALL_HEIGHT = 24;

export interface Gaze {
  /** In pixels of the sprite, from the middle. */
  x: number;
  y: number;
  open: boolean;
}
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
  const top = gaze.open ? middleY - 8 * arch ** 0.8 : bottom - 1.5;
  if (y > top && y < bottom) {
    const [dx, dy] = [x - middleX - gaze.x, y - middleY - gaze.y];
    const far = Math.hypot(dx, dy);
    if (dx > -3.6 && dx < -1 && dy > -3.6 && dy < -1) return SHINE;
    if (far < 2.9) return PUPIL;
    if (far < 6.2) return shade(IRIS, 0.55 + dy / 12, x, y);
    if (far < 7) return LINE;
    return shade(WHITE, 0.4 + (y - top) / 8, x, y);
  }
  if ((y <= top && y > top - 1.6) || (y >= bottom && y < bottom + 1)) return LINE;
  if (y < top && y > crease) return shade(LID, 0.95 - (y - crease) / (gaze.open ? 8 : 26), x, y);
  return undefined;
}

export function drawSmallEye(context: CanvasRenderingContext2D, gaze: Gaze): void {
  const image = context.createImageData(SMALL_WIDTH, SMALL_HEIGHT);
  for (let y = 0; y < SMALL_HEIGHT; y++) {
    for (let x = 0; x < SMALL_WIDTH; x++) {
      const color = smallPixel(x, y, gaze);
      if (color) image.data.set([...color, 255], (y * SMALL_WIDTH + x) * 4);
    }
  }
  context.putImageData(image, 0, 0);
}
