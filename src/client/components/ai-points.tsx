import type { Briefing } from "../../shared/map";
import { describeAge, Time } from "./time";

/** An answer the AI wrote, with a button for every source it named. */
export function AiPoints({ label, answer, titles, onSource }: { label: string; answer: Briefing; titles: string[]; onSource: (index: number) => void }) {
  return (
    <article aria-label={label}>
      <p className="text-sm font-medium">Written by AI, {describeAge(answer.writtenAt)}. Not checked by a person.</p>
      {answer.points.length === 0 ? <p className="mt-2">The items it was given do not answer this. That does not mean nothing happened.</p> : null}
      <ul className="mt-2 space-y-3">
        {answer.points.map((point, index) => (
          <li key={index} className="border-l-2 border-line pl-3 wrap-anywhere">
            {point.text}{" "}
            {point.sources.map((id) => (titles[id - 1] === undefined ? null : (
              <button key={id} type="button" onClick={() => { onSource(id - 1); }} title={titles[id - 1]} className="mx-0.5 min-h-6 min-w-6 border border-line px-1 text-xs text-accent hover:bg-accent-soft">
                <span className="sr-only">Source </span>{id}
              </button>
            )))}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">
        {answer.dropped > 0 ? `${answer.dropped} left out because they named no source. ` : ""}
        {answer.note ? `${answer.note} ${answer.service} answered instead. ` : `Answered by ${answer.service}. `}
        Model <span className="font-mono wrap-anywhere">{answer.model}</span>, <Time iso={answer.writtenAt} />. {answer.remainingToday} left today.
      </p>
    </article>
  );
}
