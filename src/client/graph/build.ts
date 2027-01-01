import type { Indicator, IndicatorType } from "../../shared/indicator";
import type { Finding } from "../../shared/lookup";
import { findPivots, readTrail } from "../lib/pivots";

export const MOST_NODES = 300;
/** Each one asks every source that knows its kind, so this keeps a graph within the limit of lookups a minute. */
export const MOST_EXPANDED = 20;

export interface GraphNode { key: string; indicator: Indicator; expanded: boolean }
/** One finding that names the other end. */
export interface Reason { sourceId: string; linksOpen: boolean; finding: Finding }
export interface GraphEdge { key: string; from: string; to: string; reasons: Reason[] }
export interface Graph { nodes: Map<string, GraphNode>; edges: GraphEdge[]; leftOut: number }
/** What the sources said about one expanded node. */
export interface Answer { about: Indicator; sourceId: string; linksOpen: boolean; findings: readonly Finding[] }

export const keyOf = ({ type, value }: Indicator) => `${type} ${value}`;

const read = new WeakMap<Finding, Indicator[]>();
/** The indicators a finding names, apart from the one it is about. */
function namedIn(finding: Finding, sourceId: string, about: Indicator): Indicator[] {
  let named = read.get(finding);
  if (!named) {
    named = findPivots(finding.value, sourceId, about).flatMap(({ indicator }) => indicator ?? []);
    read.set(finding, named);
  }
  return named;
}

/** Builds the whole graph from the answers, in their order, so the same answers always give the same graph. */
export function buildGraph(expanded: readonly Indicator[], answers: readonly Answer[], most = MOST_NODES): Graph {
  const nodes = new Map<string, GraphNode>(expanded.map((indicator) => [keyOf(indicator), { key: keyOf(indicator), indicator, expanded: true }]));
  const edges = new Map<string, GraphEdge>();
  const leftOut = new Set<string>();
  for (const { about, sourceId, linksOpen, findings } of answers) {
    const from = keyOf(about);
    for (const finding of findings) {
      for (const indicator of namedIn(finding, sourceId, about)) {
        const to = keyOf(indicator);
        if (!nodes.has(to)) {
          if (nodes.size >= most) { leftOut.add(to); continue; }
          nodes.set(to, { key: to, indicator, expanded: false });
        }
        const key = `${from} > ${to}`;
        const edge = edges.get(key) ?? { key, from, to, reasons: [] };
        edges.set(key, edge);
        if (!edge.reasons.some((reason) => reason.finding === finding)) edge.reasons.push({ sourceId, linksOpen, finding });
      }
    }
  }
  return { nodes, edges: [...edges.values()], leftOut: leftOut.size };
}

/** Without some kinds. What was asked about always stays. */
export function withoutKinds(graph: Graph, hidden: ReadonlySet<IndicatorType>): Graph {
  if (hidden.size === 0) return graph;
  const nodes = new Map([...graph.nodes].filter(([, { expanded, indicator }]) => expanded || !hidden.has(indicator.type)));
  return { ...graph, nodes, edges: graph.edges.filter(({ from, to }) => nodes.has(from) && nodes.has(to)) };
}

/** "MX, NS": what links two nodes, each once. */
export const relation = ({ reasons }: GraphEdge) => [...new Set(reasons.map(({ finding }) => finding.title))].join(", ");

/** What was expanded, kept with the page in the browser's history and not in its address. Checked, because history can hold anything. */
export function readExpanded(state: unknown, start: Indicator): Indicator[] {
  const kept = state && typeof state === "object" && "expanded" in state ? readTrail({ trail: state.expanded }, MOST_EXPANDED) : [];
  return [...new Map([start, ...kept].map((indicator) => [keyOf(indicator), indicator])).values()].slice(0, MOST_EXPANDED);
}
