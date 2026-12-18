// Logical pixels shared by map labels and overlays that must avoid them.
// Raster supersampling only changes the texture resolution.
export const cityLabelStyles = {
  capital:    {fontSize: 30,   weight: 600, textOffset: 9,   padding: 10, height: 68},
  provincial: {fontSize: 28,   weight: 500, textOffset: 8.2, padding: 10, height: 68},
  regular:    {fontSize: 26.4, weight: 400, textOffset: 7,   padding: 10, height: 68},
  minor:      {fontSize: 22.8, weight: 400, textOffset: 5.4, padding: 8,  height: 58},
} as const;

export function cityLabelTier(city: {capital?: boolean; provincial?: boolean; minor?: boolean}) {
  return city.capital ? 'capital' : city.provincial ? 'provincial' : city.minor ? 'minor' : 'regular';
}

interface CityLocation {
  x: number;
  y: number;
}

type PriorityCity = CityLocation & {
  name?: string; capital?: boolean; provincial?: boolean; minor?: boolean;
  pop?: number; population?: number; historical?: boolean;
};
export type CityTier = ReturnType<typeof cityLabelTier>;
const tiers = { capital: 3, provincial: 2, regular: 1, minor: 0 };
const retention = 1.2;
const population = (c: PriorityCity) => Math.max(0, c.population ?? c.pop ?? 0);

export function cityPlaceKey(city: CityLocation) {
  return Math.round(city.x) + ',' + Math.round(city.y);
}

export function cityPriority<T extends PriorityCity>(city: T, previous?: CityTier, cutoff = 0, index = 0, manual = false) {
  let tier: CityTier = cityLabelTier(city);
  const pop = population(city);
  // A change of data window is not a change of civic status. Keep the
  // current type size around the moving major/minor population cutoff.
  if (cutoff && pop && (previous === 'regular' || previous === 'minor') &&
      (tier === 'regular' || tier === 'minor') &&
      pop * retention >= cutoff && pop <= cutoff * retention) tier = previous;
  const retained = previous === tier;
  // The historical window orders uncounted towns by their first recorded
  // year before the name tie-break. Preserve that order for otherwise tied towns.
  const chronology = city.historical && city.minor && !pop ? index : Number.MAX_SAFE_INTEGER;
  const manualRank = manual ? index : Number.MAX_SAFE_INTEGER;
  return { city, tier, retained, score: pop * (retained ? retention : 1), manualRank, chronology } as const;
}

export function compareCityPriority(a: ReturnType<typeof cityPriority>, b: ReturnType<typeof cityPriority>) {
  // Compare scores, never pairwise population ratios: the latter can make
  // a three-way contest non-transitive. Preserve explicit mode order per tier.
  const order = tiers[b.tier] - tiers[a.tier] ||
    a.manualRank - b.manualRank || b.score - a.score ||
    Number(b.retained) - Number(a.retained) || a.chronology - b.chronology;
  if (order) return order;
  const an = a.city.name ?? '', bn = b.city.name ?? '';
  return (an < bn ? -1 : an > bn ? 1 : 0) || a.city.x - b.city.x || a.city.y - b.city.y;
}

// Reveal distances must respect the same hierarchy as collision selection.
// Rebuild the spatial index only when the catalogue or a promotion changes.
export function rankCityCatalogue<T extends PriorityCity>(rows: T[], manual: boolean, previous?: (key: string) => CityTier | undefined) {
  let cutoff = Infinity;
  const ranked = rows.map((city, i) => {
    const priority = cityPriority(city, previous?.(cityPlaceKey(city)), 0, i, manual);
    if (priority.tier === 'regular' && priority.score > 0) cutoff = Math.min(cutoff, population(city));
    return priority;
  }).sort(compareCityPriority);
  return { rows: ranked.map(item => item.city), cutoff: manual || !Number.isFinite(cutoff) ? 0 : cutoff };
}

interface CityNode {
  rank: number;
  firstRank: number;
  left: CityNode | null;
  right: CityNode | null;
}

const recentLayouts = new Map<string, number[]>();
const rowLayouts = new WeakMap<readonly CityLocation[], number[]>();
const layoutLimit = 24;
let lastLayout: { coordinates: Float64Array; scales: number[] } | undefined;

function buildTree(coordinates: Float64Array, ranks: number[], axis: number): CityNode | null {
  if (!ranks.length) return null;
  ranks.sort((a, b) => coordinates[a * 2 + axis] - coordinates[b * 2 + axis]);
  const mid = ranks.length >>> 1;
  const rank = ranks[mid];
  const left = buildTree(coordinates, ranks.slice(0, mid), 1 - axis);
  const right = buildTree(coordinates, ranks.slice(mid + 1), 1 - axis);
  return { rank, firstRank: Math.min(rank, left?.firstRank ?? rank, right?.firstRank ?? rank), left, right };
}

function nearestEarlier(
  coordinates: Float64Array, node: CityNode | null, rank: number, axis: number, best: number,
): number {
  if (!node || node.firstRank >= rank || best === 0) return best;
  const dx = (coordinates[rank * 2] - coordinates[node.rank * 2]) / 96;
  const dy = (coordinates[rank * 2 + 1] - coordinates[node.rank * 2 + 1]) / 30;
  if (node.rank < rank) best = Math.min(best, dx * dx + dy * dy);
  const split = axis === 0 ? dx : dy;
  const near = split < 0 ? node.left : node.right;
  const far = split < 0 ? node.right : node.left;
  best = nearestEarlier(coordinates, near, rank, 1 - axis, best);
  return split * split < best ? nearestEarlier(coordinates, far, rank, 1 - axis, best) : best;
}

export function getCityRevealScales(rows: readonly CityLocation[]): number[] {
  const known = rowLayouts.get(rows);
  if (known) return known;

  const coordinates = new Float64Array(rows.length * 2);
  for (let i = 0; i < rows.length; i++) {
    coordinates[i * 2] = rows[i].x;
    coordinates[i * 2 + 1] = rows[i].y;
  }
  const key = coordinates.join(',');
  let scales = recentLayouts.get(key);
  if (scales) {
    recentLayouts.delete(key);
  } else {
    // The order is the priority. An unchanged prefix has the same set of earlier neighbours.
    let prefix = 0;
    if (lastLayout) {
      const previous = lastLayout.coordinates;
      while (prefix < Math.min(coordinates.length, previous.length) / 2
        && coordinates[prefix * 2] === previous[prefix * 2]
        && coordinates[prefix * 2 + 1] === previous[prefix * 2 + 1]) prefix++;
    }
    scales = lastLayout?.scales.slice(0, prefix) ?? [];
    if (rows.length && !prefix) scales.push(Infinity);
    if (scales.length < rows.length) {
      const tree = buildTree(coordinates, rows.map((_, rank) => rank), 0);
      for (let rank = scales.length; rank < rows.length; rank++) {
        scales.push(Math.sqrt(nearestEarlier(coordinates, tree, rank, 0, Infinity)));
      }
    }
  }
  lastLayout = { coordinates, scales };
  rowLayouts.set(rows, scales);
  recentLayouts.set(key, scales);
  if (recentLayouts.size > layoutLimit) recentLayouts.delete(recentLayouts.keys().next().value!);
  return scales;
}
