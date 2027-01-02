import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "./index.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { AlertsPage } from "./alerts/alerts-page";
import { ArchivePage } from "./archive/archive-page";
import { BuzzPage } from "./buzz/buzz-page";
import { CasePage } from "./cases/case-page";
import { CasesPage } from "./cases/cases-page";
import { TodayPage } from "./today/today-page";
import { Shell } from "./components/shell";
import { OwnerOnly } from "./guests/guests";
import { CountryPage } from "./country/country-page";
import { GraphPage } from "./graph/graph-page";
import { FindPage } from "./find/find-page";
import { Intro } from "./intro/intro";
import { queryClient } from "./lib/queries";
import { ChartPage } from "./monitor/chart-page";
import { ComparePage } from "./monitor/compare-page";
import { HelpPage } from "./monitor/help-page";
import { MonitorPage, PanelPage } from "./monitor/monitor-page";
import { NotFoundPage } from "./pages/not-found-page";
import { ResultsPage } from "./pages/results-page";
import { SearchPage } from "./pages/search-page";
import { SourcesPage } from "./pages/sources-page";
import { SystemPage } from "./pages/system-page";
import { WatchlistPage } from "./watchlist/watchlist-page";
import { WeatherPage } from "./weather/weather-page";

// The map library is large, so it loads only with the map.
const MapPage = lazy(() => import("./map/map-page"));

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Intro>
        <BrowserRouter>
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<TodayPage />} />
              <Route path="map" element={<Suspense fallback={<p role="status" className="p-6 text-muted">Loading the map…</p>}><MapPage /></Suspense>} />
              <Route path="monitor" element={<MonitorPage />} />
              <Route path="markets" element={<MonitorPage group="markets" />} />
              <Route path="buzz" element={<BuzzPage />} />
              <Route path="panel/:code" element={<PanelPage />} />
              <Route path="chart/:symbol" element={<ChartPage />} />
              <Route path="compare" element={<ComparePage />} />
              <Route path="country/:code" element={<CountryPage />} />
              <Route path="weather" element={<WeatherPage />} />
              <Route path="watchlist" element={<WatchlistPage />} />
              <Route path="alerts" element={<OwnerOnly><AlertsPage /></OwnerOnly>} />
              <Route path="archive" element={<OwnerOnly><ArchivePage /></OwnerOnly>} />
              <Route path="cases" element={<OwnerOnly><CasesPage /></OwnerOnly>} />
              <Route path="cases/:id" element={<OwnerOnly><CasePage /></OwnerOnly>} />
              <Route path="help" element={<HelpPage />} />
              <Route path="search" element={<SearchPage />} />
              <Route path="find" element={<FindPage />} />
              <Route path="graph" element={<GraphPage />} />
              <Route path="results" element={<ResultsPage />} />
              <Route path="sources" element={<OwnerOnly><SourcesPage /></OwnerOnly>} />
              <Route path="system" element={<OwnerOnly><SystemPage /></OwnerOnly>} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </Intro>
    </QueryClientProvider>
  </StrictMode>,
);
