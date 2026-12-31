import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "./index.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { Shell } from "./components/shell";
import { queryClient } from "./lib/queries";
import { NotFoundPage } from "./pages/not-found-page";
import { ResultsPage } from "./pages/results-page";
import { SearchPage } from "./pages/search-page";
import { SystemPage } from "./pages/system-page";

// The map library is large, so it loads only with the map.
const MapPage = lazy(() => import("./map/map-page"));

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<Suspense fallback={<p role="status" className="p-6 text-muted">Loading the map…</p>}><MapPage /></Suspense>} />
            <Route path="search" element={<SearchPage />} />
            <Route path="results" element={<ResultsPage />} />
            <Route path="system" element={<SystemPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
