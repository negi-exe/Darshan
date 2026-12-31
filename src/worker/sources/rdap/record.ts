import { z } from "zod";

// Response format: RFC 9083. Only the fields named here are read, so anything else a
// registry sends, including names, addresses, emails, phone numbers and free-text remarks,
// is dropped before it can be stored, shown or logged.

const text = z.string().max(500);
// Not every member is always sent (RFC 9083, verified erratum 7340).
const event = z.object({ eventAction: text.optional(), eventDate: text.optional() });
const publicId = z.object({ type: text.optional(), identifier: z.union([text, z.number().transform(String)]).optional() });
const entity = z.object({
  roles: z.array(text).optional(),
  publicIds: z.array(publicId).optional(),
  // jCard (RFC 7095): ["vcard", [[name, parameters, type, value], ...]]
  vcardArray: z.tuple([z.literal("vcard"), z.array(z.array(z.unknown()))]).optional().catch(undefined),
});

export const recordSchema = z.object({
  objectClassName: text,
  handle: text.optional(),
  ldhName: text.optional(),
  unicodeName: text.optional(),
  status: z.array(text).optional(),
  events: z.array(event).optional().catch(undefined),
  nameservers: z.array(z.object({ ldhName: text.optional() })).optional(),
  secureDNS: z.object({ delegationSigned: z.boolean().optional() }).optional().catch(undefined),
  startAddress: text.optional(),
  endAddress: text.optional(),
  startAutnum: z.number().optional(),
  endAutnum: z.number().optional(),
  name: text.optional(),
  type: text.nullish(),
  country: text.optional(),
  parentHandle: text.optional(),
  entities: z.array(entity).optional().catch(undefined),
});
type Received = z.infer<typeof recordSchema>;

/** What Darshan keeps from a registration record. */
export type SafeRecord = Omit<Received, "entities"> & {
  registrar?: { name?: string; ianaId?: string };
  /** Networks only, and only when the registry marks the holder as an organization. */
  organization?: string;
};

export function withoutPersonalData({ entities = [], ...record }: Received): SafeRecord {
  const safe: SafeRecord = { ...record };
  const registrar = entities.find(({ roles }) => roles?.includes("registrar"));
  if (registrar) {
    const name = nameOf(registrar.vcardArray);
    const ianaId = registrar.publicIds?.find(({ type }) => type?.toLowerCase().includes("iana"))?.identifier;
    safe.registrar = { ...(name ? { name } : {}), ...(ianaId ? { ianaId } : {}) };
  }
  // Domains are often registered by people, so a domain's registrant is never read.
  if (record.objectClassName === "ip network" || record.objectClassName === "autnum") {
    const holder = entities.find(({ roles, vcardArray }) => roles?.includes("registrant") && property(vcardArray, "kind") === "org");
    const organization = holder && nameOf(holder.vcardArray);
    if (organization) safe.organization = organization;
  }
  return safe;
}

type Card = z.infer<typeof entity>["vcardArray"];

function property(card: Card, name: string): string | undefined {
  const value = card?.[1].find((item) => item[0] === name)?.[3];
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 300) : undefined;
}

const nameOf = (card: Card) => property(card, "fn") ?? property(card, "org");
