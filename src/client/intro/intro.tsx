import { useEffect, useRef, useState, type ReactNode } from "react";
import { drawEye, EYE_HEIGHT, EYE_WIDTH, OPENING_MS, poseAt } from "./draw-eye";

const SEEN = "darshan-opened";
/** Few frames, on purpose: sprites move in steps. */
const FRAME_MS = 60;
const LEAVING_MS = 600;

function wasOpened(): boolean {
  try {
    return sessionStorage.getItem(SEEN) !== null;
  } catch {
    return false;
  }
}

type Stage = "closed" | "opening" | "leaving" | "gone";

/** The closed eye that opens the site, once per tab. The site loads behind it. */
export function Intro({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<Stage>(() => (wasOpened() ? "gone" : "closed"));
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (stage === "closed" && context) drawEye(context, poseAt(0));
    if (stage === "opening") {
      const started = performance.now();
      const timer = setInterval(() => {
        const ms = performance.now() - started;
        if (context) drawEye(context, poseAt(ms));
        if (ms >= OPENING_MS) setStage("leaving");
      }, FRAME_MS);
      return () => { clearInterval(timer); };
    }
    if (stage === "leaving") {
      if (context) drawEye(context, poseAt(OPENING_MS));
      const timer = setTimeout(() => { setStage("gone"); }, LEAVING_MS);
      return () => { clearTimeout(timer); };
    }
    return undefined;
  }, [stage]);

  const press = () => {
    try {
      sessionStorage.setItem(SEEN, "yes");
    } catch {
      // Without storage the eye shows again next time.
    }
    // A second press skips the rest.
    if (stage === "opening" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) setStage("gone");
    else if (stage === "closed") setStage("opening");
  };

  return (
    <>
      <div inert={stage === "closed" || stage === "opening"}>{children}</div>
      {stage === "gone" ? null : (
        <div className={`intro ${stage}`} role="dialog" aria-label="Darshan is closed">
          {/* The page has nothing else to do yet, so the keyboard starts here. */}
          <button type="button" autoFocus onClick={press} aria-label={stage === "closed" ? "Open Darshan" : "Skip the opening"}>
            <canvas ref={canvas} width={EYE_WIDTH} height={EYE_HEIGHT} />
          </button>
          <p aria-hidden="true">{stage === "closed" ? "Press the eye" : ""}</p>
        </div>
      )}
    </>
  );
}
