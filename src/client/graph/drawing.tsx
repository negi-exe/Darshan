import cytoscape, { type Core, type NodeSingular, type StylesheetJson } from "cytoscape";
import { useEffect, useRef } from "react";
import { INDICATOR_TYPES, type IndicatorType } from "../../shared/indicator";
import { relation, type Graph } from "./build";
import { LOOKS } from "./looks";

/** Cytoscape adds a style element unless one with this id exists. The security policy blocks those, so index.css holds the rule. */
const STYLE_ID = "__________cytoscape_stylesheet";

function styles(): StylesheetJson {
  const css = getComputedStyle(document.documentElement);
  const color = (name: string) => css.getPropertyValue(name).trim();
  return [
    { selector: "node", style: { label: "data(label)", width: 16, height: 16, "font-family": "IBM Plex Mono, monospace", "font-size": 10, color: color("--ink"), "text-valign": "bottom", "text-margin-y": 3, "text-outline-color": color("--panel"), "text-outline-width": 2, "min-zoomed-font-size": 7, "border-width": 1, "border-color": color("--ink") } },
    ...INDICATOR_TYPES.map((type: IndicatorType) => ({ selector: `node[type = "${type}"]`, style: { shape: LOOKS[type].shape, "background-color": color(LOOKS[type].color) } })),
    { selector: "node[?expanded]", style: { width: 26, height: 26, "font-size": 12, "border-width": 3 } },
    { selector: "edge", style: { width: 1, "line-color": color("--muted"), "line-opacity": 0.5, "target-arrow-color": color("--muted"), "target-arrow-shape": "triangle", "arrow-scale": 0.7, "curve-style": "bezier", label: "data(label)", "font-family": "IBM Plex Sans, sans-serif", "font-size": 8, color: color("--muted"), "text-outline-color": color("--panel"), "text-outline-width": 2, "min-zoomed-font-size": 8, "text-rotation": "autorotate" } },
    { selector: "node.chosen", style: { "border-width": 5, "border-color": color("--accent") } },
    { selector: "edge.chosen", style: { "line-color": color("--accent"), "line-opacity": 0.7, "target-arrow-color": color("--accent") } },
  ];
}

/** Keeps dots large enough to hit, and the names that matter readable, however far out the picture is. */
function rescale(cy: Core): void {
  const zoom = cy.zoom();
  cy.batch(() => {
    cy.nodes().forEach((node) => {
      const expanded = node.data("expanded") === true;
      const size = expanded ? Math.max(26, 20 / zoom) : Math.max(16, 11 / zoom);
      const named = expanded || node.hasClass("chosen") || node.hasClass("pointed");
      node.style({ width: size, height: size, ...(named ? { "font-size": Math.max(10, 13 / zoom), "text-outline-width": Math.max(2, 3 / zoom), "min-zoomed-font-size": 0, "z-index": 10 } : { "font-size": 10, "text-outline-width": 2, "min-zoomed-font-size": 7, "z-index": 0 }) });
    });
  });
}

const short = (text: string) => (text.length > 32 ? `${text.slice(0, 31)}…` : text);

/** The picture only. The table next to it holds the same, for the keyboard and for screen readers. */
export default function Drawing({ graph, chosen, onChoose }: { graph: Graph; chosen: string; onChoose: (key: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const drawn = useRef<Core>(null);
  const choose = useRef(onChoose);
  useEffect(() => { choose.current = onChoose; }, [onChoose]);

  useEffect(() => {
    if (!document.getElementById(STYLE_ID)) {
      const marker = document.createElement("meta");
      marker.id = STYLE_ID;
      document.head.append(marker);
    }
    const cy = cytoscape({ container: box.current, style: styles(), minZoom: 0.1, maxZoom: 4, autoungrabify: false, boxSelectionEnabled: false });
    cy.on("tap", "node", (event) => { choose.current((event.target as NodeSingular).id()); });
    cy.on("zoom", () => { rescale(cy); });
    cy.on("mouseover mouseout", "node", (event) => { (event.target as NodeSingular).toggleClass("pointed", event.type === "mouseover"); rescale(cy); });
    drawn.current = cy;
    const theme = new MutationObserver(() => { cy.style(styles()); });
    theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    const size = new ResizeObserver(() => { cy.resize(); });
    if (box.current) size.observe(box.current);
    return () => { theme.disconnect(); size.disconnect(); cy.destroy(); drawn.current = null; };
  }, []);

  // Several answers arrive close together, so the picture waits a moment and moves once.
  useEffect(() => {
    const timer = setTimeout(() => { if (drawn.current) draw(drawn.current, graph); }, 250);
    return () => { clearTimeout(timer); };
  }, [graph]);

  useEffect(() => {
    const mark = () => {
      const cy = drawn.current;
      if (!cy) return;
      cy.elements(".chosen").removeClass("chosen");
      const node = cy.getElementById(chosen);
      node.addClass("chosen");
      node.connectedEdges().addClass("chosen");
      rescale(cy);
    };
    mark();
    const timer = setTimeout(mark, 300);
    return () => { clearTimeout(timer); };
  }, [chosen, graph]);

  const zoom = (by: number) => {
    const cy = drawn.current;
    cy?.zoom({ level: cy.zoom() * by, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
  };
  const button = "size-9 border border-line bg-panel font-medium hover:bg-accent-soft";
  return (
    <div className="relative h-[28rem] overflow-hidden border border-line bg-panel sm:h-[34rem]">
      <div ref={box} role="img" aria-label={`Graph of ${graph.nodes.size} things and ${graph.edges.length} links. The table below holds the same.`} className="h-full w-full" />
      <div className="absolute top-2 right-2 flex flex-col gap-1">
        <button type="button" aria-label="Zoom in" onClick={() => { zoom(1.4); }} className={button}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => { zoom(1 / 1.4); }} className={button}>−</button>
        <button type="button" aria-label="Show all" title="Show all" onClick={() => { drawn.current?.fit(undefined, 30); }} className={button}>□</button>
      </div>
    </div>
  );
}

function draw(cy: Core, graph: Graph): void {
  const wanted = new Set([...graph.nodes.keys(), ...graph.edges.map(({ key }) => key)]);
  cy.elements().filter((element) => !wanted.has(element.id())).remove();
  let added = 0;
  cy.batch(() => {
    // New nodes start around the one they came from, so the rest keeps its place.
    const parent = new Map(graph.edges.map(({ from, to }) => [to, from] as const));
    for (const { key, indicator, expanded } of graph.nodes.values()) {
      const node = cy.getElementById(key);
      const data = { type: indicator.type, label: short(indicator.value), expanded };
      if (node.nonempty()) { node.data(data); continue; }
      const from = cy.getElementById(parent.get(key) ?? "");
      const center = from.nonempty() ? from.position() : { x: 0, y: 0 };
      const angle = added * 2.4;
      const distance = added === 0 && from.empty() ? 0 : 60 + 6 * Math.sqrt(added) * 4;
      cy.add({ group: "nodes", data: { id: key, ...data }, position: { x: center.x + distance * Math.cos(angle), y: center.y + distance * Math.sin(angle) } });
      added++;
    }
    for (const edge of graph.edges) {
      const label = short(relation(edge));
      const known = cy.getElementById(edge.key);
      if (known.nonempty()) known.data({ label });
      else { cy.add({ group: "edges", data: { id: edge.key, source: edge.from, target: edge.to, label } }); added++; }
    }
  });
  if (added > 0) cy.layout({ name: "cose", animate: false, randomize: false, fit: true, padding: 30, nodeDimensionsIncludeLabels: true, numIter: graph.nodes.size > 150 ? 200 : 600, idealEdgeLength: () => 70, nodeRepulsion: () => 12_000 }).run();
  // The layout makes a tall shape, and the box is wide.
  const { w, h } = cy.nodes().boundingBox({ includeLabels: false });
  const stretch = w > 0 && h > 0 ? Math.min(2, Math.max(1, (cy.width() / cy.height()) / (w / h))) : 1;
  if (added > 0) cy.nodes().positions((node) => ({ x: node.position("x") * stretch, y: node.position("y") }));
  if (added > 0) cy.fit(undefined, 30);
  rescale(cy);
}
