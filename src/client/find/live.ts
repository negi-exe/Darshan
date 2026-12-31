import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { headlinesQuery, LAYER_IDS, layerOf, layerQuery, type LayerId } from "../map/layers";
import type { MapItem } from "../map/parse";
import type { Row } from "../monitor/data";
import { exploitedQuery, outbreaksQuery } from "../monitor/panels";
import type { Found } from "./match";

const SEARCHED = LAYER_IDS.filter((id) => layerOf(id).group === "Events" || ["control", "displaced", "launches", "nuclear", "bases", "spaceports", "waterways"].includes(id));
const fromRow = (row: Row, sourceName: string, day: string): MapItem => {
  const time = Date.parse(day);
  return { id: row.id, title: row.title, weight: 0, facts: row.facts, ...(row.link ? { link: row.link } : {}), ...(Number.isNaN(time) ? {} : { time }), sourceName, sourceUrl: row.sourceUrl, retrievedAt: row.retrievedAt, raw: row.raw };
};
const day = (row: Row) => (typeof row.cells[0] === "string" ? row.cells[0] : "");

/** Everything the map and the monitor know, in one list. */
export function useLiveData() {
  const layers = useQueries({ queries: SEARCHED.map((id) => layerQuery(id, "7d")) });
  const headlines = useQuery(headlinesQuery);
  const exploited = useQuery(exploitedQuery);
  const outbreaks = useQuery(outbreaksQuery);
  const sources = [
    ...layers.map((query, index) => ({ name: layerOf(SEARCHED[index] as LayerId).label, query })),
    { name: "News headlines", query: headlines }, { name: "Exploited vulnerabilities", query: exploited }, { name: "Disease outbreaks", query: outbreaks },
  ];
  const updated = sources.map(({ query }) => query.dataUpdatedAt).join();
  const all = useMemo((): Found[] => [
    ...SEARCHED.flatMap((layer, index) => (layers[index]?.data?.items ?? []).map((item) => ({ label: layerOf(layer).label, layer, item }))),
    ...(headlines.data?.items ?? []).map((item) => ({ label: "News headlines", item })),
    ...(exploited.data?.rows ?? []).map((row) => ({ label: "Exploited vulnerabilities", item: { ...fromRow(row, "CISA", day(row)), title: `${row.id}, ${row.title}` } })),
    ...(outbreaks.data?.rows ?? []).map((row) => ({ label: "Disease outbreaks", item: fromRow(row, "World Health Organization", day(row)) })),
    // "updated" stands for the query results, which are new objects on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [updated]);
  return { all, waiting: sources.filter(({ query }) => query.isPending).map(({ name }) => name), failed: sources.filter(({ query }) => query.error) };
}
