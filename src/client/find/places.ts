export interface Place {
  /** ISO code, for a country. */
  code?: string;
  name: string;
  lat: number;
  lon: number;
  zoom: number;
}

export const findLink = (text: string) => `/find#${encodeURIComponent(text.trim())}`;

/** A sign at the start of the text narrows the search. */
export const SCOPES = {
  all: { prefix: "", name: "Everything" },
  companies: { prefix: "@", name: "Companies" },
  vulnerabilities: { prefix: "!", name: "Vulnerabilities" },
  places: { prefix: "#", name: "Places" },
  rules: { prefix: "~", name: "US government notices" },
} as const;
export type Scope = keyof typeof SCOPES;

export function readScope(text: string): { scope: Scope; text: string } {
  const typed = text.trim();
  const found = (Object.keys(SCOPES) as Scope[]).find((scope) => SCOPES[scope].prefix !== "" && typed.startsWith(SCOPES[scope].prefix));
  return found ? { scope: found, text: typed.slice(1).trim() } : { scope: "all", text: typed };
}
