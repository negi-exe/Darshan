/**
 * How the logo's eye feels. It comes only from how the owner treats it, never from the data: an eye that
 * looked worried about the news would be a threat score.
 */
export type Mood = "calm" | "excited" | "surprised" | "sleepy" | "asleep" | "angry";

/** Sent to the window when an alert goes off. */
export const ALERT_EVENT = "darshan-alert";

const SECOND = 1_000;
const LASTS = { excited: 5 * SECOND, surprised: 1.2 * SECOND, angry: 8 * SECOND };
type Passing = keyof typeof LASTS;
/** Pokes this close together annoy it. */
const POKES = { count: 4, within: 2.5 * SECOND };
/** Back and forth over the eye this often is a stroke. */
const TURNS = { count: 3, within: 1.5 * SECOND };
const isNight = (hour: number) => hour >= 23 || hour < 5;

export class Pet {
  private feeling: { mood: Passing; until: number } | undefined;
  private pokes: number[] = [];
  private turns: number[] = [];
  private direction = 0;
  private lastActive: number;

  constructor(now: number) {
    this.lastActive = now;
  }

  at(now: number, hour: number): Mood {
    if (this.feeling && now < this.feeling.until) return this.feeling.mood;
    const idle = now - this.lastActive;
    // It tires sooner late at night.
    const [sleepy, asleep] = isNight(hour) ? [15 * SECOND, 45 * SECOND] : [45 * SECOND, 120 * SECOND];
    return idle >= asleep ? "asleep" : idle >= sleepy ? "sleepy" : "calm";
  }

  /** Anything the owner does. Waking it from sleep startles it. */
  notice(now: number, hour: number): void {
    const wasAsleep = this.at(now, hour) === "asleep";
    this.lastActive = now;
    if (wasAsleep) this.feel("surprised", now);
  }

  poke(now: number): void {
    this.pokes = [...this.pokes, now].filter((time) => now - time < POKES.within);
    if (this.pokes.length < POKES.count) return;
    this.pokes = [];
    this.feel("angry", now);
  }

  /** The cursor or finger moved sideways over the eye. Stroking an angry eye calms it first. */
  stroke(now: number, sideways: number): void {
    const direction = Math.sign(sideways);
    if (direction === 0 || direction === this.direction) return;
    this.direction = direction;
    this.turns = [...this.turns, now].filter((time) => now - time < TURNS.within);
    if (this.turns.length < TURNS.count) return;
    this.turns = [];
    if (this.feeling?.mood === "angry" && now < this.feeling.until) this.feeling = undefined;
    else this.feel("excited", now);
  }

  /** One of the owner's alerts went off. The line on the page says which. */
  alert(now: number): void {
    this.lastActive = now;
    this.feel("surprised", now, 3 * SECOND);
  }

  private feel(mood: Passing, now: number, lasts = LASTS[mood]): void {
    this.feeling = { mood, until: now + lasts };
  }
}
