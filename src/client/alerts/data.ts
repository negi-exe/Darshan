import { queryOptions } from "@tanstack/react-query";
import { alertsSchema, type NewAlert } from "../../shared/alerts";
import { apiAsk, apiGet, apiPost } from "../lib/api";
import { queryClient } from "../lib/queries";

export const alertsQuery = queryOptions({
  queryKey: ["alerts"],
  queryFn: ({ signal }) => apiGet("/api/alerts", alertsSchema, signal),
  staleTime: 30_000,
  refetchInterval: 60_000,
  // Also in a tab nobody is looking at, because that is when a notification helps.
  refetchIntervalInBackground: true,
  retry: false,
});

export async function addAlert(alert: NewAlert): Promise<void> {
  queryClient.setQueryData(alertsQuery.queryKey, await apiAsk("/api/alerts", alert, alertsSchema));
}
const refresh = () => queryClient.invalidateQueries({ queryKey: alertsQuery.queryKey });
export const deleteAlert = (id: string) => apiPost(`/api/alerts/${id}/delete`).then(refresh);
export const markSeen = () => apiPost("/api/alerts/seen").then(refresh);

export const alertLink = (values: Record<string, string>) => `/alerts#${new URLSearchParams(values).toString()}`;
