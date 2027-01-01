import { z } from "zod";
import { describeHash, type Indicator } from "../../../shared/indicator";
import type { Finding } from "../../../shared/lookup";
import { ABUSE_CH, askAbuseCh, day, list, number, words } from "../abuse-ch";
import { withoutEmails } from "../redact";
import type { SourceAdapter } from "../types";

// Documentation: https://urlhaus-api.abuse.ch/
const HOST = "urlhaus-api.abuse.ch";
const SITE = "https://urlhaus.abuse.ch";
const NAME = "URLhaus";
const MOST = 50;

const text = z.string().nullish();
// `reporter` is left out on purpose: it names a person.
const entry = z.object({ id: number.optional(), url_id: number.optional(), url: z.string(), url_status: text, date_added: text, last_online: text, firstseen: text, threat: text, tags: list });
const blacklists = z.object({ spamhaus_dbl: text, surbl: text }).nullish();
const payload = z.object({ firstseen: text, filename: text, file_type: text, response_sha256: text, signature: text });
const answers = {
  url: entry.extend({ blacklists, payloads: z.array(payload).nullish().transform((items) => items ?? []) }),
  host: z.object({ firstseen: text, url_count: number.nullish(), blacklists, urls: z.array(entry) }),
  payload: z.object({ md5_hash: text, sha256_hash: text, file_type: text, signature: text, firstseen: text, lastseen: text, url_count: number.nullish(), urls: z.array(entry) }),
};

const SPAMHAUS: Readonly<Record<string, string>> = {
  spammer_domain: "Spam domain", phishing_domain: "Phishing domain", botnet_cc_domain: "Botnet control domain", abused_legit_spam: "Hacked site used for spam", abused_legit_malware: "Hacked site used for malware",
  abused_legit_phishing: "Hacked site used for phishing", abused_legit_botnetcc: "Hacked site used to control a botnet", abused_redirector: "Abused link shortener or redirector",
};

export const urlhaus: SourceAdapter = {
  ...ABUSE_CH,
  id: "urlhaus",
  name: NAME,
  description: "Web addresses that spread malware, as reported to abuse.ch.",
  accepts: ["domain", "ip", "url", "hash"],
  forms: ["IPv4", "MD5", "SHA-256"],
  hosts: new Set([HOST]),
  linksOpen: true,

  async lookup(input, context) {
    const retrievedAt = context.now().toISOString();
    const sourceUrl = pageFor(input);
    const make = (title: string, value: string, raw: unknown, url = sourceUrl): Finding => withoutEmails({ title, value, sourceName: NAME, sourceUrl: url, retrievedAt, raw });
    const address = (found: z.infer<typeof entry>) => {
      const id = found.id ?? found.url_id;
      const added = day(found.date_added ?? found.firstseen);
      return make("Malware address", words([found.url, found.url_status ?? "status unknown", added && `added ${added}`, found.tags.length > 0 && `tagged ${found.tags.join(" ")}`]), found, id === undefined ? sourceUrl : `${SITE}/url/${id}/`);
    };
    const listed = (lists: z.infer<typeof blacklists>) => [
      ...(lists?.spamhaus_dbl && lists.spamhaus_dbl !== "not listed" ? [make("Listed by Spamhaus", SPAMHAUS[lists.spamhaus_dbl] ?? lists.spamhaus_dbl, { spamhaus_dbl: lists.spamhaus_dbl })] : []),
      ...(lists?.surbl === "listed" ? [make("Listed by SURBL", "Yes", { surbl: lists.surbl })] : []),
    ];
    const ask = <T>(path: string, field: string, schema: z.ZodType<T>) => askAbuseCh(context, `https://${HOST}/v1/${path}/`, { type: "application/x-www-form-urlencoded", text: new URLSearchParams({ [field]: input.value }).toString() }, schema);
    const finish = (findings: Finding[] | null, total = 0) => ({
      status: findings?.length ? ("ok" as const) : ("empty" as const), findings: findings ?? [], retrievedAt, sourceUrl, warnings: [],
      notes: [
        ...(findings?.length ? ["“Online” means that URLhaus last saw it serving malware. Do not open these addresses."] : []),
        ...(total > MOST ? [`URLhaus knows ${total.toLocaleString("en")} addresses. The newest ${MOST} are shown.`] : []),
      ],
    });

    if (input.type === "url") {
      const found = await ask("url", "url", answers.url);
      if (!found) return finish(null);
      const { payloads, blacklists: lists, ...own } = found;
      return finish([
        address(own),
        ...(own.last_online ? [make("Last seen online", own.last_online, { last_online: own.last_online })] : []),
        ...listed(lists),
        ...payloads.slice(0, MOST).map((file) => make("File it served", words([file.response_sha256 ?? "hash unknown", file.signature, file.file_type, file.firstseen && `seen ${day(file.firstseen)}`]), file)),
      ]);
    }
    if (input.type === "hash") {
      const found = await ask("payload", describeHash(input.value) === "MD5" ? "md5_hash" : "sha256_hash", answers.payload);
      if (!found) return finish(null);
      const { urls, ...file } = found;
      const fact = (title: string, value: string | null | undefined, key: keyof typeof file) => (value ? [make(title, value, { [key]: file[key] })] : []);
      return finish([
        ...fact("Malware family", file.signature, "signature"), ...fact("File type", file.file_type, "file_type"), ...fact("MD5", file.md5_hash, "md5_hash"), ...fact("SHA-256", file.sha256_hash, "sha256_hash"),
        ...fact("First seen", file.firstseen, "firstseen"), ...fact("Last seen", file.lastseen, "lastseen"), ...urls.slice(0, MOST).map(address),
      ], file.url_count ?? urls.length);
    }
    const found = await ask("host", "host", answers.host);
    if (!found) return finish(null);
    return finish([
      ...listed(found.blacklists),
      ...(found.firstseen ? [make("First reported", found.firstseen, { firstseen: found.firstseen })] : []),
      ...found.urls.slice(0, MOST).map(address),
    ], found.url_count ?? found.urls.length);
  },
};

function pageFor({ type, value }: Indicator): string {
  return type === "domain" || type === "ip" ? `${SITE}/host/${encodeURIComponent(value)}/` : `${SITE}/browse.php?search=${encodeURIComponent(value)}`;
}
