// Launch Window Radar model.
//
// Idea: price a protocol that records no token by what the market already
// pays for live-token protocols in the same category. For every category we
// take the median market-cap / TVL multiple of its live protocols (ratios
// winsorised so one outlier cannot set the price), then adjust that
// multiple for the protocol's own seven-day TVL growth, how long it has run
// without a token, and how many chains it operates on. Very large TVL is
// dampened, because the biggest pools are mostly other people's collateral
// and do not convert into token value one-for-one.
//
// Eligibility mirrors the watchlist rule and extends it to the whole board:
// a row must record no token, and wrapped / staked / bridged products and
// centralised exchanges are set aside with the live-token set, never ranked
// as if they were about to launch. The watchlist is always covered in full.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  grade: string;
  signal: number;
  model: {
    category_multiple: number;
    comps_count: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    tvl_dampener: number;
    tvl_quality: number;
  };
  farm_steps: string[];
}

export interface LiveRow {
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
}

export interface RadarData {
  as_of: string;
  floor_usd: number;
  universe: number;
  pre_token: number;
  live_token: number;
  watchlist_size: number;
  global_multiple: number;
  category_multiples: { category: string; multiple: number; comps: number }[];
  rows: BoardRow[];
  live: LiveRow[];
}

const DAY_MS = 86_400_000;
const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX',
]);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
export const BOARD_ROWS = 180;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function recordsNoToken(p: SnapshotProtocol): boolean {
  return !p.gecko_id && !p.symbol;
}

/** True when the protocol is a plausible future launch, not a wrapper or a venue. */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  return p.tvl_usd > 0;
}

function median(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round4 = (v: number) => Math.round(v * 10_000) / 10_000;

/** Median live mcap/TVL per category, plus the global fallback. */
export function categoryMultiples(snapshot: Snapshot) {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (recordsNoToken(p) || !p.mcap_usd || p.tvl_usd <= 0) continue;
    const ratio = clamp(p.mcap_usd / p.tvl_usd, 0.01, 3);
    all.push(ratio);
    const key = p.category ?? 'Other';
    const list = byCategory.get(key) ?? [];
    list.push(ratio);
    byCategory.set(key, list);
  }
  const global = all.length ? median(all) : 0.2;
  const table = new Map<string, { multiple: number; comps: number }>();
  for (const [category, ratios] of byCategory) {
    // Shrink thin categories hard toward the global median: a category
    // priced by one live token is an anecdote, not a comparable set, and
    // must not outrank a category priced by forty.
    const weight = ratios.length / (ratios.length + 18);
    const multiple = weight * median(ratios) + (1 - weight) * global;
    table.set(category, { multiple: clamp(multiple, 0.03, 1.2), comps: ratios.length });
  }
  return { global, table };
}

export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  multiples: ReturnType<typeof categoryMultiples>,
) {
  const age = ageDays(asOf, p.listed_at);
  const comp = multiples.table.get(p.category ?? 'Other');
  const categoryMultiple = comp ? comp.multiple : multiples.global;
  const growthPct = clamp(p.change_7d ?? 0, -50, 100);
  const growthMult = 1 + (growthPct / 100) * 0.45;
  const ageForModel = age ?? 365;
  // A protocol that has run for years with no token has either a real
  // community to reward or no launch coming; the curve rewards the first
  // reading mildly and caps out at three years.
  const maturityMult = 0.72 + (Math.min(ageForModel, 1095) / 1095) * 0.43;
  const breadthMult = 1 + Math.min(Math.max(p.chains.length - 1, 0), 7) * 0.02;
  const dampener = 1 / (1 + (p.tvl_usd / 2_000_000_000) * 0.18);
  // TVL quality: curators and allocators report assets that sit in other
  // protocols' vaults, so the same dollar is counted twice in the snapshot.
  // Their fee claim on it is real but thinner than an owner's TVL.
  const quality = p.category === 'Risk Curators' ? 0.45
    : p.category === 'Onchain Capital Allocator' ? 0.6 : 1;
  const implied = Math.max(
    1,
    Math.round(p.tvl_usd * categoryMultiple * growthMult * maturityMult * breadthMult * dampener * quality),
  );
  // Signal is a 0-100 farming-priority score, separate from value: fresh
  // growth, a long tokenless run, multi-chain presence and real size.
  const signal = Math.round(clamp(
    34
      + clamp(growthPct, -30, 60) * 0.45
      + Math.min(ageForModel, 1095) / 1095 * 22
      + Math.min(p.chains.length, 8) * 1.6
      + clamp(Math.log10(Math.max(p.tvl_usd, 1)) - 6, 0, 3.5) * 4,
    1, 99,
  ));
  return {
    age, implied, signal,
    grade: signal >= 72 ? 'A' : signal >= 56 ? 'B' : 'C',
    model: {
      category_multiple: round4(categoryMultiple),
      comps_count: comp ? comp.comps : 0,
      growth_multiplier: round4(growthMult),
      maturity_multiplier: round4(maturityMult),
      breadth_multiplier: round4(breadthMult),
      tvl_dampener: round4(dampener),
      tvl_quality: quality,
    },
  };
}

function capitalTier(tvl: number): { amount: string; days: number } {
  if (tvl >= 500_000_000) return { amount: '$2,000-$5,000', days: 90 };
  if (tvl >= 100_000_000) return { amount: '$750-$2,000', days: 75 };
  if (tvl >= 25_000_000) return { amount: '$250-$750', days: 60 };
  return { amount: '$50-$250', days: 45 };
}

function categoryAction(p: SnapshotProtocol, amount: string, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('dex')) return `Trade both ways on ${name} on ${chain} at least twice a week and provide ${amount} of liquidity to a major pair; volume plus LP time is the classic points recipe, budget about $2-$8 a week in swap fees and gas.`;
  if (c.includes('lend') || c.includes('cdp')) return `Supply ${amount} of a major asset on ${name} (${chain}), borrow a small amount against it and repay within a week, then repeat monthly; lenders and borrowers both earn the history a snapshot rewards, cost is gas plus interest of a few dollars.`;
  if (c.includes('derivative') || c.includes('option') || c.includes('perpetual')) return `Open and close small positions on ${name} on ${chain} across at least four separate weeks, keeping margin near ${amount} and leverage low; consistent trader history beats one large trade, allow $10-$40 total in trading fees.`;
  if (c.includes('yield') || c.includes('allocator') || c.includes('curator') || c.includes('vault')) return `Deposit ${amount} into a ${name} vault on ${chain} and leave it through at least one rebalance cycle; vault share-days are the measurable contribution, and withdrawing early usually forfeits the season.`;
  if (c.includes('rwa')) return `Hold ${amount} of the tokenised asset ${name} offers on ${chain} and complete its identity or eligibility checks early; RWA launches reward verified holders, and verification queues close before snapshots.`;
  if (c.includes('bridge')) return `Bridge ${amount} through ${name} on ${chain} in both directions on different weeks, varying the amount slightly each time; repeated genuine routes read as a user, one round trip reads as a sybil.`;
  if (c.includes('staking') || c.includes('restaking')) return `Stake ${amount} through ${name} on ${chain} and delegate to an active operator instead of the default; operator choice and holding time are the two signals a future distribution can measure.`;
  return `Use ${name} on ${chain} with ${amount} in the way its core product intends, at least once a week; genuine recurring use of the main feature is what a points or snapshot programme can actually count.`;
}

export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const second = p.chains[1];
  const { amount, days } = capitalTier(p.tvl_usd);
  const steps = [
    `Start on ${chain} with a fresh wallet you control and keep a simple log of dates, amounts and transaction hashes for ${p.name}; if a claim ever opens, that log is how you prove the activity was yours.`,
    categoryAction(p, amount, chain),
    `Hold the position for at least ${days} days and top up once rather than churn: most programmes weight duration, and ${p.name} has run ${age === null ? 'with no listed start date in the snapshot' : `about ${age} days`} with no token recorded, so patience is the edge late farmers cannot buy.`,
    second
      ? `Repeat the core action once on ${second} as well; ${p.name} operates on ${p.chains.length} chains in the snapshot, and multi-chain users are usually a separate, smaller reward tier.`
      : `Follow ${p.name}'s official channels and governance or points pages weekly, and join any testnet, quest or early-user programme the moment it opens; those lists are often snapshotted before any public announcement.`,
    `Cap total spend: keep gas and fees under about 3% of the ${amount} deployed, never chase a rumoured snapshot date, and withdraw if TVL falls more than 40% from the snapshot level or the team goes silent for a month.`,
  ];
  return steps.map((s) => s.slice(0, 600));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const multiples = categoryMultiples(snapshot);
  const watch = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const scored = snapshot.protocols
    .filter((p) => watch.has(p.slug) || isLaunchCandidate(p))
    .map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, multiples) }))
    .sort((a, b) => b.s.implied - a.s.implied || b.p.tvl_usd - a.p.tvl_usd);
  const chosen: typeof scored = [];
  const seen = new Set<string>();
  for (const item of scored) {
    if (chosen.length >= BOARD_ROWS && !watch.has(item.p.slug)) continue;
    if (seen.has(item.p.slug)) continue;
    seen.add(item.p.slug);
    chosen.push(item);
  }
  for (const slug of snapshot.watchlist) {
    if (seen.has(slug)) continue;
    const p = bySlug.get(slug);
    if (!p) continue;
    chosen.push({ p, s: scoreProtocol(p, snapshot.as_of, multiples) });
    seen.add(slug);
  }
  chosen.sort((a, b) => b.s.implied - a.s.implied || b.p.tvl_usd - a.p.tvl_usd);
  const board: BoardRow[] = chosen.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    age_days: s.age,
    watchlist: watch.has(p.slug),
    implied_value_usd: s.implied,
    grade: s.grade,
    signal: s.signal,
    model: s.model,
    farm_steps: farmSteps(p, s.age),
  }));
  const live: LiveRow[] = snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.mcap_usd && p.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 24)
    .map((p) => ({
      name: p.name, category: p.category, tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!, multiple: round4(p.mcap_usd! / p.tvl_usd),
    }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    universe: snapshot.protocols.length,
    pre_token: snapshot.protocols.filter(recordsNoToken).length,
    live_token: snapshot.protocols.filter((p) => !recordsNoToken(p)).length,
    watchlist_size: snapshot.watchlist.length,
    global_multiple: round4(multiples.global),
    category_multiples: [...multiples.table.entries()]
      .map(([category, v]) => ({ category, multiple: round4(v.multiple), comps: v.comps }))
      .sort((a, b) => b.multiple - a.multiple),
    rows: board,
    live,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot must carry protocols[] and watchlist[]');
  }
  return {
    as_of: String(raw.as_of ?? ''),
    source: String(raw.source ?? ''),
    floor_usd: Number(raw.floor_usd ?? 0),
    protocols: raw.protocols as SnapshotProtocol[],
    watchlist: raw.watchlist as string[],
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'duplicate slug on board';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length) return `watchlist missing: ${missing.slice(0, 5).join(', ')}`;
  let previous = Number.POSITIVE_INFINITY;
  for (const [i, row] of board.entries()) {
    if (row.rank !== i + 1) return `rank gap at ${row.slug}`;
    if (!(row.implied_value_usd > 0)) return `non-positive value at ${row.slug}`;
    if (row.implied_value_usd > previous) return `value rises at rank ${row.rank}`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `farm steps count at ${row.slug}`;
    for (const step of row.farm_steps) {
      if (step.trim().length < 20 || step.trim().length > 600) return `farm step length at ${row.slug}`;
    }
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
