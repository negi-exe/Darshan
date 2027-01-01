import { afterEach, describe, expect, it, vi } from "vitest";
import { enoughLeft, linesOf, topicEntries } from "../../src/client/ai/explain";
import * as buzz from "../../src/client/buzz/data";
import { findHype, findThings, type PlaceName } from "../../src/client/buzz/hype";
import type { FeedFile } from "../../src/client/map/read";
import type { Row } from "../../src/client/monitor/data";
import fixtures from "../fixtures/buzz.json";

const RETRIEVED = "2026-12-31T07:20:00.000Z";
const file = (value: unknown): FeedFile => ({ text: typeof value === "string" ? value : JSON.stringify(value), sourceUrl: "https://source.example/feed", retrievedAt: RETRIEVED });
const cell = (row: Row | undefined, index: number) => { const value = row?.cells[index]; return typeof value === "string" ? value : value?.text; };
const lists = () => ({
  Google: buzz.parseSearches(file(fixtures.searches)), Wikipedia: buzz.parseReading(file(fixtures.wikiNewest), file(fixtures.wikiBefore)),
  Bluesky: buzz.parseBluesky(file(fixtures.bluesky)), Mastodon: { rows: [...buzz.parseTags(file(fixtures.tags)).rows, ...buzz.parseLinks(file(fixtures.links)).rows], skipped: 0 },
  "Hacker News": buzz.parseStories(file(fixtures.stories)), Imgflip: buzz.parseMemes(file(fixtures.memes)), CoinGecko: buzz.parseCoins(file(fixtures.coins)),
});
const seen = () => Object.entries(lists()).flatMap(([place, { rows, others = [] }]: [string, buzz.Trends]) => [...rows, ...others].map((row) => ({ place: place as PlaceName, row })));
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("trend lists", () => {
  it("shows searches largest first, with the news behind them", () => {
    const { rows, skipped } = buzz.parseSearches(file(fixtures.searches));
    expect([rows.map(({ title }) => title), skipped]).toEqual([["atlantis storm", "small search"], 0]);
    expect(rows[0]).toMatchObject({ link: "https://news.example/storm", sourceUrl: "https://source.example/feed", retrievedAt: RETRIEVED });
    expect(rows[0]?.facts).toContainEqual(["In the news", "Storm nears Atlantis & its islands (Example News)"]);
  });

  it("ranks articles by readers gained, and leaves out pages that are always there", () => {
    const { rows, others } = buzz.parseReading(file(fixtures.wikiNewest), file(fixtures.wikiBefore));
    // New Topic was not on the day before's list, so it had at most the 5,000 of the last one there.
    expect(rows.map((row) => [row.title, cell(row, 0)])).toEqual([["Atlantis", "+30,000"], ["New Topic", "+20,000"], ["Jane Example", "+1,000"]]);
    expect(others?.map(({ title }) => title)).toEqual(["King (2026 film)"]);
    expect(rows[1]?.facts[1]?.[1]).toContain("Not among the 1,000 most read");
    expect(buzz.topDay(file(fixtures.wikiNewest))).toBe("2026-12-30");
  });

  it("counts today and yesterday, not the whole week", () => {
    expect(buzz.parseTags(file(fixtures.tags)).rows[0]?.facts[0]?.[1]).toBe("75");
  });

  it("reads stories, memes and coins", () => {
    const { rows } = buzz.parseStories(file(fixtures.stories));
    expect(rows.map(({ link }) => link)).toEqual(["https://blog.example/atlantis", "https://news.ycombinator.com/item?id=2"]);
    expect(cell(buzz.parseMemes(file(fixtures.memes)).rows[0], 2)).toBe("1,593,500");
    expect(buzz.parseCoins(file(fixtures.coins)).rows.map((row) => cell(row, 2))).toEqual(["+9.1%", "Not given"]);
  });

  it("never keeps who wrote or posted something", () => {
    expect(JSON.stringify(lists())).not.toMatch(/PRIVATE|files\.example/);
  });

  it("treats an answer it cannot read as a failure, not as nothing trending", () => {
    for (const read of [buzz.parseSearches, buzz.parseBluesky, buzz.parseTags, buzz.parseLinks, buzz.parseStories, buzz.parseMemes, buzz.parseCoins]) expect(() => read(file("<html>blocked</html>"))).toThrow("could not be read");
    expect(() => buzz.parseMemes(file({ success: false }))).toThrow();
    expect(buzz.parseTags(file([])).rows).toEqual([]);
  });
});

describe("topics in several places", () => {
  it("finds a name inside sentences and headlines", () => {
    const [first] = findHype(seen());
    expect(first).toMatchObject({ topic: "Atlantis", places: 4 });
    expect(new Set(first?.seen.map(({ place }) => place))).toEqual(new Set(["Google", "Wikipedia", "Bluesky", "Hacker News"]));
  });

  it("reads a joined hashtag, and ignores matches by chance", () => {
    const topics = findHype(seen()).map(({ topic }) => topic);
    expect(topics).toContain("New Topic");
    // Two people called John, and a film called King beside "King tides".
    for (const chance of ["John", "King", "Example"]) expect(topics).not.toContain(chance);
  });

  it("needs two places, not two entries", () => {
    expect(findHype(seen().filter(({ place }) => place === "Bluesky"))).toEqual([]);
  });
});

describe("which topics can be followed", () => {
  const answer = (...bodies: unknown[]) => {
    const fetch = vi.fn<(url: URL) => Promise<Response>>();
    for (const body of bodies) fetch.mockResolvedValueOnce(Response.json(body));
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };
  const ask = (...topics: string[]) => findThings(topics, new AbortController().signal);

  it("allows things, and refuses people and anything unknown", async () => {
    answer(fixtures.categories);
    expect(await ask("Atlantis", "Jane Example", "Nobody Knows This")).toEqual(["Atlantis"]);
  });

  it("refuses pages about what happened to one person, name lists and pages without categories", async () => {
    const page = (title: string, ...categories: string[]) => ({ title, categories: categories.map((name) => ({ title: `Category:${name}` })) });
    answer({ query: { pages: [page("Murder of A B", "2026 crimes"), page("Smith", "Surnames of English origin"), page("Mercury"), page("Old King", "1910 deaths"), { title: "Gone", missing: true }, page("China", "Countries in Asia", "People's republics")] } });
    expect(await ask("Murder of A B", "Smith", "Mercury", "Old King", "Gone", "China")).toEqual(["China"]);
  });

  it("reads every part of a long answer, and allows nothing when it never ends", async () => {
    const part = (name: string, more: boolean) => ({ ...(more ? { continue: { clcontinue: "x", continue: "||" } } : {}), query: { pages: [{ title: "Someone", categories: [{ title: name }] }] } });
    const fetch = answer(part("Category:Things", true), part("Category:Living people", false));
    expect(await ask("Someone")).toEqual([]);
    expect(fetch.mock.calls[1]?.[0].searchParams.get("clcontinue")).toBe("x");
    answer(...Array.from({ length: 4 }, () => part("Category:Things", true)));
    expect(await ask("Someone")).toEqual([]);
  });

  it("says so when Wikipedia does not answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 429 })));
    await expect(ask("Atlantis")).rejects.toThrow("limiting requests");
  });
});

describe("explanations", () => {
  const answer = (over: object = {}) => ({ points: [{ text: "A storm nears.", sources: [1] }], dropped: 0, service: "Mistral", model: "m", note: null, writtenAt: "2027-01-01T08:00:00.000Z", remainingToday: 50, ...over });
  const now = Date.parse("2027-01-01T09:00:00.000Z");

  it("gives the AI only topics that something was published about", () => {
    const { rows } = buzz.parseSearches(file(fixtures.searches));
    expect(rows.find(({ title }) => title === "small search")?.why).toBeUndefined();
    const entries = topicEntries(rows);
    expect(entries.map(({ text }) => text)).toEqual(["atlantis storm: Storm nears Atlantis & its islands (Example News)"]);
    expect(linesOf({ answer: answer(), items: entries })).toEqual(new Map([["atlantis storm", "A storm nears."]]));
    expect(linesOf({ answer: answer({ points: [{ text: "x", sources: [9] }] }), items: entries }).size).toBe(0);
  });

  it("stops writing by itself when few answers are left today", () => {
    expect(enoughLeft({}, now)).toBe(true);
    expect(enoughLeft({ a: { answer: answer(), items: [] } }, now)).toBe(true);
    const low = { a: { answer: answer(), items: [] }, b: { answer: answer({ writtenAt: "2027-01-01T08:30:00.000Z", remainingToday: 10 }), items: [] } };
    expect(enoughLeft(low, now)).toBe(false);
    expect(enoughLeft(low, now + 86_400_000)).toBe(true);
  });

  it("describes articles, but never a person's", async () => {
    const fetch = vi.fn<(url: URL) => Promise<Response>>()
      .mockResolvedValueOnce(Response.json(fixtures.categories))
      .mockResolvedValueOnce(Response.json({ query: { pages: [{ title: "Atlantis", pageprops: { "wikibase-shortdesc": `Island in the writings of Plato ${"and more ".repeat(30)}` } }] } }));
    vi.stubGlobal("fetch", fetch);
    const intros = await buzz.loadAbout(["Atlantis", "Jane Example"], new AbortController().signal);
    expect([...intros.keys()]).toEqual(["Atlantis"]);
    expect(intros.get("Atlantis")).toMatch(/^Island in the writings of Plato .{100,150}…$/);
    expect(fetch.mock.calls[1]?.[0].searchParams.get("titles")).toBe("Atlantis");
  });

  it("reads short videos without saying whose they are", () => {
    const item = (videoId: string, title: string) => ({ id: { kind: "youtube#video", videoId }, snippet: { publishedAt: "2026-12-31T10:00:00Z", title, channelTitle: "SOMEONE", channelId: "SOMEONE" } });
    const { rows, skipped } = buzz.parseVideos(file({ items: [item("abcdefghijk", "It&#39;s new &amp; short"), item("bad id", "x")] }));
    expect(skipped).toBe(1);
    expect(rows[0]).toMatchObject({ title: "It's new & short", link: "https://www.youtube.com/watch?v=abcdefghijk" });
    expect(JSON.stringify(rows)).not.toContain("SOMEONE");
  });
});
