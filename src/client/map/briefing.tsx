import { useMutation } from "@tanstack/react-query";
import { briefingSchema, type BriefingRequest } from "../../shared/map";
import { describeAge, Time } from "../components/time";
import { ApiError, apiAsk } from "../lib/api";
import type { LayerId } from "./layers";
import type { MapItem } from "./parse";
import type { Selection } from "./world-map";

const DAY_MS = 86_400_000;

/** The words in an article's address, which say more than the coded event does. */
function addressWords(link: string | undefined): string {
  if (!link) return "";
  const words = new URL(link).pathname.split("/").map((part) => part.replace(/\.\w+$/, "").split(/[-_]+/)).sort((a, b) => b.length - a.length)[0] ?? [];
  return words.length >= 4 ? `. Article address: ${words.join(" ").slice(0, 120)}` : "";
}

/** The most serious recent items from each source, so one busy source cannot crowd out the rest. */
export function chooseItems(data: Partial<Record<LayerId, MapItem[]>>, headlines: MapItem[], now: number): Selection[] {
  const recent = (items: MapItem[] | undefined, minWeight: number, count: number) =>
    (items ?? [])
      .filter((item) => item.weight >= minWeight && item.time !== undefined && item.time > now - DAY_MS)
      .sort((a, b) => b.weight - a.weight || (b.time ?? 0) - (a.time ?? 0))
      .slice(0, count);
  const from = (layer: LayerId, minWeight: number, count: number): Selection[] => recent(data[layer], minWeight, count).map((item) => ({ layer, item }));
  return [
    ...from("disasters", 2, 8), ...from("quakes", 2, 6), ...from("natural", 2, 6), ...from("reports", 1, 18),
    ...recent(headlines, 0, 22).map((item): Selection => ({ layer: "headlines", item })),
  ];
}

export function Briefing({ choices, waiting, onSelect }: { choices: Selection[]; waiting: boolean; onSelect: (selection: Selection) => void }) {
  const briefing = useMutation({
    mutationFn: async (used: Selection[]) => {
      const items: BriefingRequest["items"] = used.map(({ layer, item }, index) => ({
        id: index + 1,
        text: `${item.sourceName}: ${item.title}${layer === "reports" ? addressWords(item.link) : ""}`.slice(0, 300),
      }));
      return { answer: await apiAsk("/api/briefing", { items }, briefingSchema), used };
    },
  });
  const { data, error, isPending } = briefing;

  return (
    <div className="px-4 py-3">
      <p className="text-sm text-muted">
        An AI model summarizes what the map’s sources reported in the last 24 hours. It can be wrong, so open the numbered sources. Titles go to
        Cloudflare Workers AI, never your searches.
      </p>
      <button
        type="button"
        disabled={isPending || waiting || choices.length === 0}
        onClick={() => { briefing.mutate(choices); }}
        className="mt-3 min-h-9 border border-accent bg-accent px-3 font-medium text-panel hover:underline disabled:cursor-default disabled:border-line disabled:bg-page disabled:text-muted disabled:no-underline"
      >
        {isPending ? "Writing…" : waiting ? "Waiting for sources…" : data ? "Write a new briefing" : `Write a briefing from ${choices.length} items`}
      </button>
      <div role="status" className="mt-3">
        {!waiting && choices.length === 0 ? <p>No source has anything recent to summarize.</p> : null}
        {error ? <p className="border-l-4 border-bad pl-3">{error instanceof ApiError ? error.message : "The briefing could not be written."}</p> : null}
      </div>
      {data ? (
        <article aria-label="AI briefing">
          <p className="text-sm font-medium">Written by AI, {describeAge(data.answer.writtenAt)}. Not checked by a person.</p>
          <ul className="mt-2 space-y-3">
            {data.answer.points.map((point, index) => (
              <li key={index} className="border-l-2 border-line pl-3">
                {point.text}{" "}
                {point.sources.map((id) => {
                  const source = data.used[id - 1];
                  return source ? (
                    <button key={id} type="button" onClick={() => { onSelect(source); }} title={source.item.title} className="mx-0.5 min-h-6 min-w-6 border border-line px-1 text-xs text-accent hover:bg-accent-soft">
                      <span className="sr-only">Source </span>{id}
                    </button>
                  ) : null;
                })}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">
            {data.answer.dropped > 0 ? `${data.answer.dropped} left out because they named no source. ` : ""}
            Model <span className="font-mono wrap-anywhere">{data.answer.model}</span>, <Time iso={data.answer.writtenAt} />. {data.answer.remainingToday} left today.
          </p>
        </article>
      ) : null}
    </div>
  );
}
