import { z } from "zod";
import type { SourceAdapter } from "../types";

// Documentation: https://documenter.getpostman.com/view/7679680/SVYrrxuU
const HOST = "api.gleif.org";
const NAME = "GLEIF";

const record = z.object({
  id: z.string(),
  attributes: z.object({
    entity: z.object({
      legalName: z.object({ name: z.string() }),
      headquartersAddress: z.object({ city: z.string().nullish(), country: z.string().nullish() }),
      jurisdiction: z.string().nullish(),
      category: z.string().nullish(),
      status: z.string().nullish(),
      creationDate: z.string().nullish(),
    }),
    registration: z.object({ status: z.string().nullish(), lastUpdateDate: z.string().nullish() }),
  }),
});
type LeiRecord = z.infer<typeof record>;
const list = z.object({ data: z.array(record), meta: z.object({ pagination: z.object({ total: z.number() }) }) });
const single = z.object({ data: record });
const words = (code: string | null | undefined) => (code ?? "").replaceAll("_", " ").toLowerCase();

export const gleif: SourceAdapter = {
  id: "gleif",
  name: NAME,
  description: "The global register of legal entity identifiers (LEIs), which companies need to trade in financial markets. Many small companies have none.",
  accepts: ["org"],
  hosts: new Set([HOST]),
  cacheTtlSeconds: 24 * 60 * 60,
  minIntervalMs: 0,
  limit: "60 a minute.",
  termsUrl: "https://www.gleif.org/en/meta/lei-data-terms-of-use",
  linksOpen: true,

  async lookup({ value }, { client, now }) {
    const retrievedAt = now().toISOString();
    const accept = "application/vnd.api+json";
    const base = `https://${HOST}/api/v1/lei-records`;
    const lei = /^[A-Z0-9]{18}\d{2}$/.exec(value.toUpperCase())?.[0];
    const url = lei ? `${base}/${lei}` : `${base}?${new URLSearchParams({ "filter[entity.names]": value, "page[size]": "20" }).toString()}`;
    let records: LeiRecord[];
    let total = 0;
    if (lei) {
      const answer = await client.getJson({ url, accept, schema: single });
      records = answer.found ? [answer.body.data] : [];
    } else {
      const answer = await client.getJson({ url, accept, schema: list });
      records = answer.found ? answer.body.data : [];
      total = answer.found ? answer.body.meta.pagination.total : 0;
    }
    // A sole proprietor is a person, so those are dropped before anything is stored.
    const companies = records.filter(({ attributes }) => attributes.entity.category !== "SOLE_PROPRIETOR");
    const dropped = records.length - companies.length;
    const rank = ({ attributes: { entity } }: LeiRecord) => (entity.status === "ACTIVE" ? 0 : 4) + (entity.legalName.name.toLowerCase() === value.toLowerCase() ? 0 : entity.legalName.name.toLowerCase().startsWith(value.toLowerCase()) ? 1 : 2);
    const finding = (title: string, text: string, raw: unknown, sourceUrl = url) => ({ title, value: text, sourceName: NAME, sourceUrl, retrievedAt, raw });

    const findings = companies.sort((a, b) => rank(a) - rank(b)).map((entry) => {
      const { entity, registration } = entry.attributes;
      const place = [entity.headquartersAddress.city, entity.headquartersAddress.country].filter(Boolean).join(", ");
      const raw = { lei: entry.id, legalName: entity.legalName.name, city: entity.headquartersAddress.city, country: entity.headquartersAddress.country, jurisdiction: entity.jurisdiction, category: entity.category, status: entity.status, creationDate: entity.creationDate, registration };
      return finding(entity.legalName.name, [`LEI ${entry.id}`, place, words(entity.category) === "general" ? "" : words(entity.category), words(entity.status), registration.status === "LAPSED" ? "registration not renewed" : ""].filter(Boolean).join(", "), raw, `${base}/${entry.id}`);
    });
    const warnings: string[] = [];
    if (lei && companies.length > 0) {
      for (const [path, title] of [["direct-parent", "Direct parent"], ["ultimate-parent", "Ultimate parent"]] as const) {
        const parentUrl = `${base}/${lei}/${path}`;
        try {
          const answer = await client.getJson({ url: parentUrl, accept, schema: single });
          if (answer.found && answer.body.data.attributes.entity.category !== "SOLE_PROPRIETOR") findings.push(finding(title, `${answer.body.data.attributes.entity.legalName.name}, LEI ${answer.body.data.id}`, { lei: answer.body.data.id, legalName: answer.body.data.attributes.entity.legalName.name }, parentUrl));
        } catch {
          warnings.push(`${title}: could not be read.`);
        }
      }
    }
    return {
      status: findings.length > 0 ? "ok" : "empty",
      findings, retrievedAt, sourceUrl: url, warnings,
      notes: [
        ...(lei ? [] : findings.length > 0 ? [...(total > records.length ? [`The register has ${total.toLocaleString("en")} matches. These are the first ${records.length}. Add a word to narrow it.`] : []), "Search for an LEI to see that company’s parents."] : ["No registered entity has this name. Try fewer words."]),
        ...(dropped > 0 ? [`${dropped} left out, because ${dropped === 1 ? "it is a person" : "they are people"} trading alone.`] : []),
      ],
    };
  },
};
