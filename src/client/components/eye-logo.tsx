import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { drawSmallEye, gazeAt, SMALL_HEIGHT, SMALL_WIDTH, type Gaze } from "../intro/small-eye";

const BLINK_EVERY_MS = 6_000;
const BLINK_MS = 140;
/** How long it keeps looking at a finger that has gone. */
const LINGER_MS = 1_500;

/** The logo. It looks at the cursor, or at the finger on a touch screen, and blinks now and then. */
export function EyeLogo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let gaze: Gaze = { x: 0, y: 0, open: true };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (next: Partial<Gaze>) => {
      const wanted = { ...gaze, ...next };
      if (wanted.x === gaze.x && wanted.y === gaze.y && wanted.open === gaze.open) return;
      gaze = wanted;
      drawSmallEye(context, gaze);
    };
    drawSmallEye(context, gaze);

    const look = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
      if (still.matches) return;
      clearTimeout(timer);
      const box = element.getBoundingClientRect();
      show(gazeAt(clientX - box.left - box.width / 2, clientY - box.top - box.height / 2));
    };
    const rest = () => { show({ x: 0, y: 0 }); };
    // Touches come only from the touch events, because pointer events stop when a finger starts to scroll.
    const onPointer = (event: PointerEvent) => { if (event.pointerType !== "touch") look(event); };
    const onTouch = (event: TouchEvent) => { const finger = event.touches[0]; if (finger) look(finger); };
    const onLift = () => { clearTimeout(timer); timer = setTimeout(rest, LINGER_MS); };
    const blink = setInterval(() => {
      if (still.matches || document.hidden) return;
      show({ open: false });
      setTimeout(() => { show({ open: true }); }, BLINK_MS);
    }, BLINK_EVERY_MS);

    const stop = new AbortController();
    const options = { capture: true, passive: true, signal: stop.signal };
    window.addEventListener("pointermove", onPointer, options);
    window.addEventListener("touchstart", onTouch, options);
    window.addEventListener("touchmove", onTouch, options);
    window.addEventListener("touchend", onLift, options);
    window.addEventListener("touchcancel", onLift, options);
    document.documentElement.addEventListener("pointerleave", rest, { signal: stop.signal });
    return () => {
      stop.abort();
      clearInterval(blink);
      clearTimeout(timer);
    };
  }, []);
  return (
    <Link to="/" aria-label="Darshan home" className="eye-logo shrink-0">
      <canvas ref={canvas} width={SMALL_WIDTH} height={SMALL_HEIGHT} />
    </Link>
  );
}
