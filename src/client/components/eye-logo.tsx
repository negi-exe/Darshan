import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { ALERT_EVENT, Pet } from "../intro/mood";
import { drawSmallEye, gazeAt, SMALL_HEIGHT, SMALL_WIDTH, type Gaze } from "../intro/small-eye";

const BLINK_EVERY_MS = 6_000;
const BLINK_MS = 140;
/** How long it keeps looking at a finger that has gone. */
const LINGER_MS = 1_500;

const FEEL_EVERY_MS = 300;

/**
 * The logo. It looks at the cursor, or at the finger on a touch screen, and blinks now and then.
 * It also has moods, like a pet: see intro/mood.ts. They are only for fun, so they are not announced.
 */
export function EyeLogo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let gaze: Gaze = { x: 0, y: 0, open: true, mood: "calm" };
    let snore = 0;
    const pet = new Pet(Date.now());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (next: Partial<Gaze>) => {
      const wanted = { ...gaze, ...next };
      if (wanted.x === gaze.x && wanted.y === gaze.y && wanted.open === gaze.open && wanted.mood === gaze.mood) return;
      gaze = wanted;
      drawSmallEye(context, gaze, snore);
      element.dataset["mood"] = gaze.mood;
    };
    const feel = () => {
      if (still.matches) return;
      const mood = pet.at(Date.now(), new Date().getHours());
      if (mood === "asleep") {
        // One step of the z for every third look.
        const step = Math.floor(Date.now() / (3 * FEEL_EVERY_MS)) % 4;
        if (step !== snore) { snore = step; drawSmallEye(context, gaze, snore); }
      }
      show({ mood });
    };
    const notice = () => { pet.notice(Date.now(), new Date().getHours()); feel(); };
    drawSmallEye(context, gaze);
    element.dataset["mood"] = gaze.mood;

    let lastX = 0;
    const look = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
      if (still.matches) return;
      clearTimeout(timer);
      const box = element.getBoundingClientRect();
      notice();
      if (clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom) pet.stroke(Date.now(), clientX - lastX);
      lastX = clientX;
      show(gazeAt(clientX - box.left - box.width / 2, clientY - box.top - box.height / 2));
      feel();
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
    const mood = setInterval(feel, FEEL_EVERY_MS);

    const stop = new AbortController();
    const options = { capture: true, passive: true, signal: stop.signal };
    window.addEventListener("pointermove", onPointer, options);
    window.addEventListener("touchstart", onTouch, options);
    window.addEventListener("touchmove", onTouch, options);
    window.addEventListener("touchend", onLift, options);
    window.addEventListener("touchcancel", onLift, options);
    window.addEventListener("keydown", notice, options);
    window.addEventListener("wheel", notice, options);
    window.addEventListener(ALERT_EVENT, () => { pet.alert(Date.now()); feel(); }, options);
    element.addEventListener("click", () => { pet.poke(Date.now()); feel(); }, options);
    document.documentElement.addEventListener("pointerleave", rest, { signal: stop.signal });
    return () => {
      stop.abort();
      clearInterval(blink);
      clearInterval(mood);
      clearTimeout(timer);
    };
  }, []);
  return (
    <Link to="/" aria-label="Darshan home" className="eye-logo shrink-0">
      <canvas ref={canvas} width={SMALL_WIDTH} height={SMALL_HEIGHT} />
    </Link>
  );
}
