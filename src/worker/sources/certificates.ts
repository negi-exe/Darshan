import type { Finding, SourceAnswer } from "../../shared/lookup";

/** Shared by the two certificate sources. */
export interface Certificate {
  names: readonly string[];
  issuer: string;
  notBefore: string;
  notAfter: string;
  url: string;
  raw: object;
}

const MOST_NAMES = 200;
const MOST_CERTIFICATES = 50;
const NAMES_KEPT = 20;
const HOSTNAME = /^(?:\*\.)?(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?\.)+[a-z0-9-]+$/;

/** Certificates can also name people and their email addresses, so only host names under the domain are kept. */
export function namesUnder(domain: string, names: readonly string[]): string[] {
  const kept = names.map((name) => name.trim().toLowerCase()).filter((name) => HOSTNAME.test(name) && (name === domain || name.endsWith(`.${domain}`)));
  return [...new Set(kept)];
}

export function describeCertificates(domain: string, list: readonly Certificate[], source: { name: string; url: string; retrievedAt: string }): Pick<SourceAnswer, "status" | "findings" | "notes"> {
  // Sorted before anything is cut, so that what is left out is the oldest.
  const usable = list
    .map((entry) => ({ ...entry, names: namesUnder(domain, entry.names) }))
    .filter(({ names }) => names.length > 0)
    .sort((a, b) => b.notBefore.localeCompare(a.notBefore));

  const newest = new Map<string, Certificate>();
  for (const entry of usable) for (const name of entry.names) if (!newest.has(name)) newest.set(name, entry);
  const names = [...newest.keys()].sort((a, b) => reversed(a).localeCompare(reversed(b)));

  const { name: sourceName, retrievedAt } = source;
  const findings: Finding[] = names.slice(0, MOST_NAMES).map((name) => {
    const entry = newest.get(name);
    return { title: "Name", value: name, sourceName, sourceUrl: entry?.url ?? source.url, retrievedAt, raw: { name, newestCertificate: entry && rawOf(entry) } };
  });
  for (const entry of usable.slice(0, MOST_CERTIFICATES)) {
    const more = entry.names.length - 1;
    findings.push({
      title: "Certificate",
      value: `${entry.names[0] ?? ""}${more > 0 ? ` and ${more} more` : ""}, valid ${entry.notBefore.slice(0, 10)} to ${entry.notAfter.slice(0, 10)}, from ${entry.issuer}`,
      sourceName, sourceUrl: entry.url, retrievedAt, raw: rawOf(entry),
    });
  }

  const notes = ["Only certificates that are valid today. A name here was certified. It may not be in use."];
  if (names.length > MOST_NAMES) notes.push(`${names.length.toLocaleString("en")} names were found. The first ${MOST_NAMES} are shown.`);
  if (usable.length > MOST_CERTIFICATES) notes.push(`${usable.length.toLocaleString("en")} certificates were found. The newest ${MOST_CERTIFICATES} are shown.`);
  return { status: findings.length > 0 ? "ok" : "empty", findings, notes };
}

const rawOf = ({ raw, names }: Certificate) => ({ ...raw, names: names.slice(0, NAMES_KEPT), ...(names.length > NAMES_KEPT ? { namesLeftOut: names.length - NAMES_KEPT } : {}) });
/** Puts mail.example.com next to old.mail.example.com. */
const reversed = (name: string) => name.split(".").reverse().join(".");
