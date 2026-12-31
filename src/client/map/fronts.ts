/** Works out areas and front lines from towns. An estimate: each spot goes to its nearest town. */
export interface Place {
  lat: number;
  lon: number;
  /** Places in different camps have a front between them. */
  camp: string;
  color: string;
}
type Point = [lon: number, lat: number];
export interface Patch {
  color: string;
  ring: Point[];
}
export type Front = [Point, Point];

/** How far from a town its area can reach. Beyond that, nothing is claimed. */
const REACH_KM = 32;
const KM = 111.32;
const CORNERS = 20;

interface Corner {
  x: number;
  y: number;
  /** Which place is across the edge that starts here. Missing for the outer circle. */
  across?: number;
}

export function outlineAreas(places: readonly Place[]): { patches: Patch[]; fronts: Front[] } {
  const middle = places.reduce((sum, { lat }) => sum + lat, 0) / Math.max(1, places.length);
  const width = KM * Math.cos((middle * Math.PI) / 180);
  const spots = places.map(({ lat, lon }) => ({ x: lon * width, y: lat * KM }));
  const point = ({ x, y }: { x: number; y: number }): Point => [Number((x / width).toFixed(4)), Number((y / KM).toFixed(4))];

  // Squares as wide as the reach of two towns, so only the squares around a town need checking.
  const square = 2 * REACH_KM;
  const key = (x: number, y: number) => `${x} ${y}`;
  const squares = new Map<string, number[]>();
  spots.forEach(({ x, y }, index) => {
    const name = key(Math.floor(x / square), Math.floor(y / square));
    squares.set(name, [...(squares.get(name) ?? []), index]);
  });

  const patches: Patch[] = [];
  const fronts: Front[] = [];
  spots.forEach((spot, index) => {
    const near: { other: number; far: number }[] = [];
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        for (const other of squares.get(key(Math.floor(spot.x / square) + dx, Math.floor(spot.y / square) + dy)) ?? []) {
          const to = spots[other];
          const far = to ? Math.hypot(to.x - spot.x, to.y - spot.y) : 0;
          if (far > 0 && far < square) near.push({ other, far });
        }
      }
    }
    near.sort((a, b) => a.far - b.far);
    let corners: Corner[] = Array.from({ length: CORNERS }, (_, step) => ({ x: spot.x + REACH_KM * Math.cos((step / CORNERS) * 2 * Math.PI), y: spot.y + REACH_KM * Math.sin((step / CORNERS) * 2 * Math.PI) }));
    let reach = REACH_KM;
    for (const { other, far } of near) {
      // Farther towns cannot cut into what is left.
      if (far / 2 > reach) break;
      const to = spots[other];
      if (to) corners = cut(corners, spot, to, other);
      reach = Math.max(...corners.map(({ x, y }) => Math.hypot(x - spot.x, y - spot.y)));
    }
    const first = corners[0];
    const place = places[index];
    if (!first || !place) return;
    patches.push({ color: place.color, ring: [...corners, first].map(point) });
    corners.forEach((corner, at) => {
      const next = corners[(at + 1) % corners.length];
      if (next && corner.across !== undefined && corner.across > index && places[corner.across]?.camp !== place.camp) fronts.push([point(corner), point(next)]);
    });
  });
  return { patches, fronts };
}

/** Keeps the part of a shape that is nearer to one town than to another. */
function cut(corners: readonly Corner[], from: { x: number; y: number }, to: { x: number; y: number }, other: number): Corner[] {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const half = (to.x ** 2 + to.y ** 2 - from.x ** 2 - from.y ** 2) / 2;
  const over = ({ x, y }: Corner) => x * dx + y * dy - half;
  const kept: Corner[] = [];
  corners.forEach((corner, at) => {
    const next = corners[(at + 1) % corners.length] ?? corner;
    const [a, b] = [over(corner), over(next)];
    const part = a / (a - b);
    const crossing = { x: corner.x + (next.x - corner.x) * part, y: corner.y + (next.y - corner.y) * part };
    if (a <= 0) {
      kept.push(corner);
      // The new edge starts where the shape leaves the kept half.
      if (b > 0) kept.push({ ...crossing, across: other });
    } else if (b <= 0) kept.push({ ...crossing, ...(corner.across === undefined ? {} : { across: corner.across }) });
  });
  return kept;
}
