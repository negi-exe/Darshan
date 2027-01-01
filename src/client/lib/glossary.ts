/** Plain words for what the lookup sources return. Fixed text: no search is ever sent to an AI. */
const MEANINGS: Readonly<Record<string, string>> = {
  A: "The IPv4 address the name points to. Many sites can share one.",
  AAAA: "The IPv6 address the name points to.",
  CNAME: "The name is an alias. The value is the name that really answers, often a hosting company’s.",
  MX: "Where email for the name is delivered. The lowest number is tried first.",
  NS: "The servers that answer for the name. They show who runs its DNS.",
  TXT: "Free text. Often proves to a service, such as Google or Microsoft, that the owner controls the name, or says who may send its email.",
  SOA: "Basic settings of the DNS zone, such as its main server.",
  CAA: "Which companies may issue certificates for the name.",
  "Name server": "The servers that answer for the name. They show who runs its DNS.",
  Registrar: "The company through which the name was registered.",
  Registered: "When the name was first registered. A very new name deserves more care.",
  Expires: "When the registration ends if nobody renews it.",
  Status: "What the registry allows. “Transfer prohibited” is a normal lock against theft.",
  DNSSEC: "Whether DNS answers are signed, so that nobody can forge them on the way.",
  Organization: "Who the address range or name is registered to. Often the hosting company, not the site’s owner.",
  "Address range": "The block of addresses this one belongs to.",
  "Allocation type": "How the block was given out, for example to a provider or directly to an organization.",
  "AS number": "The number of a network on the internet. One company can have several.",
  Country: "Where the block is registered. The machine can be elsewhere.",
  "Announced by": "The network that tells the internet it holds this address.",
  "Announced range": "A block of addresses the network says it holds.",
  "Neighbour before it": "A network through which others reach this one, often its internet provider.",
  "Neighbour after it": "A network reached through this one, often a customer.",
  "Reverse DNS": "The name the network’s owner gave the address. It can be out of date.",
  "Open ports": "Services that answered from the internet. Ports 80 and 443 are websites, 22 is remote login, 25 is email.",
  "Open port": "A service that answered from the internet. Ports 80 and 443 are websites, 22 is remote login, 25 is email.",
  Software: "What the service said it runs, as a product code.",
  "Possible vulnerability": "Guessed from the version number. It may already be fixed, so treat it as a question, not a fact.",
  "Host name": "A name seen with this address.",
  Tags: "Labels the source gives, such as “cloud” or “vpn”.",
  Certificate: "Proof of identity for a name. Certificates are public, so they often reveal other names of the same owner.",
  "Newest copy": "The last time the Internet Archive saved it.",
  "Severity if attacked": "How much harm an attack could do, from 0 to 10. It does not say how likely one is.",
  "Chance of attacks in 30 days": "A model’s estimate that someone will try to use this vulnerability anywhere in the world.",
  "Compared with other vulnerabilities": "The share of all known vulnerabilities with a lower estimate.",
  "Kind of weakness": "The type of mistake behind the vulnerability.",
  "Direct parent": "The company that directly controls this one.",
  "Ultimate parent": "The company at the top of the group.",
  "Scans the internet": "Whether the address was seen knocking on many machines. That alone is not an attack.",
  "Common service": "Whether the address belongs to a well-known service, such as a public DNS server.",
  "GreyNoise’s label": "GreyNoise’s own judgement of the scanner, such as “benign” for known researchers.",
};
/** The meanings of these titles, each once. Titles without one are left out. */
export function meanings(titles: readonly string[]): [string, string][] {
  return [...new Set(titles.map((title) => title.replace(/, last observed$/, "")))].flatMap((title): [string, string][] => {
    const meaning = Object.hasOwn(MEANINGS, title) ? MEANINGS[title] : undefined;
    return meaning ? [[title, meaning]] : [];
  });
}
