import { z } from "zod";
import { RETRIEVED_AT_HEADER, SOURCE_URL_HEADER } from "../../shared/map";
import { ApiError } from "../lib/api";

/** Large enough for every feed, small enough that a broken source cannot freeze the page. */
const MAX_BYTES = 24 * 1_024 * 1_024;

export interface FeedFile {
  text: string;
  sourceUrl: string;
  retrievedAt: string;
}

export const unreadable = () => new ApiError("unexpected_response", "The source’s answer could not be read. Its format may have changed.");

/** Reads a feed, unpacking gzip and zip files. */
export async function readFeed(response: Response): Promise<FeedFile> {
  const bytes = await readBytes(response.body);
  let text: string;
  try {
    text = await unpack(bytes);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw unreadable();
  }
  return {
    text,
    sourceUrl: response.headers.get(SOURCE_URL_HEADER) ?? "",
    retrievedAt: response.headers.get(RETRIEVED_AT_HEADER) ?? new Date().toISOString(),
  };
}

async function readBytes(body: ReadableStream<Uint8Array> | null): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const reader = body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new ApiError("unexpected_response", "The source’s answer is too large to show.");
    }
    chunks.push(new Uint8Array(value));
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

async function unpack(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return decompress(bytes, "gzip");
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) return decompress(firstZipEntry(bytes), "deflate-raw");
  return new TextDecoder().decode(bytes);
}

async function decompress(bytes: Uint8Array<ArrayBuffer>, format: CompressionFormat): Promise<string> {
  return new TextDecoder().decode(await readBytes(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format))));
}

/** GDELT's zip files hold one compressed file. The directory at the end says where and how long it is. */
function firstZipEntry(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const view = new DataView(bytes.buffer);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw unreadable();
  const directory = view.getUint32(end + 16, true);
  if (view.getUint16(directory + 10, true) !== 8) throw unreadable();
  const size = view.getUint32(directory + 20, true);
  const header = view.getUint32(directory + 42, true);
  const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
  return bytes.subarray(start, start + size);
}

/** Checks each row by itself, so one bad row does not hide the rest. The number skipped is shown. */
export function checkRows<T>(rows: readonly unknown[], schema: z.ZodType<T>): { rows: T[]; skipped: number } {
  const good: T[] = [];
  for (const row of rows) {
    const result = schema.safeParse(row);
    if (result.success) good.push(result.data);
  }
  if (rows.length > 0 && good.length === 0) throw unreadable();
  return { rows: good, skipped: rows.length - good.length };
}

export function parseJson<T>(text: string, schema: z.ZodType<T>): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw unreadable();
  }
  const result = schema.safeParse(value);
  if (!result.success) throw unreadable();
  return result.data;
}

/** A CSV file with a header row, as one object per line. Handles quoted commas, quotes and line breaks. */
export function parseCsv(text: string): Record<string, string>[] {
  const lines: string[][] = [];
  let line: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const char = text[i] ?? "";
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i] ?? "";
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      line.push(cell);
      cell = "";
    } else if (char === "\n") {
      line.push(cell.replace(/\r$/, ""));
      lines.push(line);
      line = [];
      cell = "";
    } else cell += char;
  }
  if (cell || line.length > 0) lines.push([...line, cell]);
  const [header = [], ...rest] = lines;
  return rest.map((cells) => Object.fromEntries(header.map((name, index) => [name, cells[index] ?? ""])));
}
