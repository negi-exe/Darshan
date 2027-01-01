import { detectIndicator, type Indicator } from "../../shared/indicator";

export interface Piece {
  text: string;
  /** What this piece opens when clicked. */
  indicator?: Indicator;
}

/** Sources whose values hold host names. Elsewhere a word with a dot in it is rarely one. */
const HOST_SOURCES = new Set(["dns", "rdap", "ripestat", "internetdb", "crtsh", "certspotter", "wayback", "urlscan", "urlhaus", "threatfox"]);
const LEI = /^[A-Z0-9]{18}\d{2}$/;
/** Words, web addresses included, without the punctuation and SPF prefixes around them. */
const WORD = /https?:\/\/(?:[^\s,;"'<>]|[,;](?!\s|$))+|[^\s,;"'()<>=]+/g;
const SPF = /^(?:include|ip4|ip6|redirect|exists|a|mx):/i;

/** Splits a value into plain text and the indicators in it. Joined together, the pieces are the value unchanged. */
export function findPivots(value: string, sourceId: string, current: Indicator): Piece[] {
  const pieces: Piece[] = [];
  let end = 0;
  const add = (piece: Piece) => {
    const last = pieces.at(-1);
    if (last && !last.indicator && !piece.indicator) last.text += piece.text;
    else if (piece.text) pieces.push(piece);
  };
  for (const { 0: word, index } of value.slice(0, 5_000).matchAll(WORD)) {
    const start = index + (SPF.exec(word)?.[0].length ?? 0);
    const text = value.slice(start, index + word.length).replace(/[.:]+$/, "").replace(/^([^(]+?)\)+$/, "$1");
    const indicator = read(text, sourceId);
    if (!indicator || (indicator.type === current.type && indicator.value === current.value)) continue;
    add({ text: value.slice(end, start) });
    add({ text, indicator });
    end = start + text.length;
  }
  add({ text: value.slice(end) });
  return pieces;
}

function read(text: string, sourceId: string): Indicator | undefined {
  if (sourceId === "gleif") return LEI.test(text) ? { type: "org", value: text } : undefined;
  // Without the email address that was in it, a link is a different link.
  if (text.length < 3 || text.length > 2_048 || text.includes("[email-removed]")) return undefined;
  const found = detectIndicator(text.replace(/^\*\./, ""));
  if (!found.ok) return undefined;
  const { type } = found.indicator;
  if (type === "ip" || type === "asn" || type === "cve") return found.indicator;
  if (!HOST_SOURCES.has(sourceId)) return undefined;
  if (type === "url") return found.indicator;
  // A real ending is letters, or xn-- for other alphabets. This leaves out versions such as 2.4.7a.
  return type === "domain" && /\.(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(found.indicator.value) ? found.indicator : undefined;
}

const MOST_STEPS = 12;

/**
 * The searches that led here. Kept with the page in the browser's history, not in its address,
 * and checked because history can hold anything.
 */
export function readTrail(state: unknown, most = MOST_STEPS): Indicator[] {
  const trail = state && typeof state === "object" && "trail" in state ? state.trail : undefined;
  if (!Array.isArray(trail)) return [];
  return trail.slice(-most).flatMap((value: unknown) => {
    const found = typeof value === "string" ? detectIndicator(value) : undefined;
    return found?.ok ? [found.indicator] : [];
  });
}

/** Going to a place already on the trail goes back to it. */
export function trailTo(trail: readonly Indicator[], current: Indicator | undefined, next: Indicator): { trail: string[] } {
  const steps = [...trail, ...(current ? [current] : [])].map(({ value }) => value);
  const at = steps.indexOf(next.value);
  return { trail: (at === -1 ? steps : steps.slice(0, at)).slice(-MOST_STEPS) };
}
