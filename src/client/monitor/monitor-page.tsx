import { useParams } from "react-router";
import { PageOverview } from "../ai/overview";
import { NotFoundPage } from "../pages/not-found-page";
import { PanelFrame } from "./panel-frame";
import { PANELS } from "./panels";

/** The markets and the world at once, or only the markets. The buzz has its own page. */
export function MonitorPage({ group }: { group?: "markets" }) {
  const shown = PANELS.filter((panel) => (group ? panel.group === group : panel.group !== "buzz"));
  // News and events first when everything is shown.
  const panels = group ? shown : [...shown].sort((a, b) => Number(a.group === "markets") - Number(b.group === "markets"));
  const title = group ? "Markets" : "Monitor";
  return (
    <>
      <title>{`${title} | Darshan`}</title>
      <h1 className="sr-only">{title}</h1>
      <div className="grid gap-2 p-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        <PageOverview name={title} panels={panels} className="sm:col-span-2 xl:col-span-3 2xl:col-span-4" />
        {panels.map((panel) => <PanelFrame key={panel.code} panel={panel} />)}
      </div>
    </>
  );
}

export function PanelPage() {
  const { code = "" } = useParams();
  const panel = PANELS.find((candidate) => candidate.code === code.toUpperCase());
  if (!panel) return <div className="px-4 py-6 md:px-8"><NotFoundPage /></div>;
  return (
    <>
      <title>{`${panel.title} | Darshan`}</title>
      <PanelFrame key={panel.code} panel={panel} full />
    </>
  );
}
