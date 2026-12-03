// Thread-aware evaluation mathematics. All deterministic, no I/O.

export interface EvalEvent {
  id: string;
  actor_id: string;
  ts: string; // ISO
  truth: string | null; // ground-truth thread id
  canonical_action: string;
  is_variant: boolean;
}

export type Prediction = Map<string, string>; // event id -> predicted session key

// -- B-Cubed Thread F1 ---------------------------------------------------------
export function bcubed(events: EvalEvent[], pred: Prediction): { precision: number; recall: number; f1: number } {
  const evs = events.filter((e) => e.truth);
  const truthMap = new Map<string, string[]>();
  const predMap = new Map<string, string[]>();
  for (const e of evs) {
    const t = truthMap.get(e.truth!) ?? [];
    t.push(e.id);
    truthMap.set(e.truth!, t);
    const p = pred.get(e.id) ?? `none-${e.id}`;
    const arr = predMap.get(p) ?? [];
    arr.push(e.id);
    predMap.set(p, arr);
  }
  const truthOf = new Map(evs.map((e) => [e.id, e.truth!]));
  const predOf = new Map(evs.map((e) => [e.id, pred.get(e.id) ?? `none-${e.id}`]));
  let pSum = 0;
  let rSum = 0;
  for (const e of evs) {
    const truthSet = new Set(truthMap.get(truthOf.get(e.id)!)!);
    const predSet = new Set(predMap.get(predOf.get(e.id)!)!);
    let overlap = 0;
    for (const x of predSet) if (truthSet.has(x)) overlap++;
    pSum += overlap / predSet.size;
    rSum += overlap / truthSet.size;
  }
  const precision = evs.length ? pSum / evs.length : 0;
  const recall = evs.length ? rSum / evs.length : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1 };
}

// -- Chronological Switch Boundary F1 ------------------------------------------
function switches(events: EvalEvent[], keyOf: (e: EvalEvent) => string): Map<string, Set<number>> {
  const byActor = new Map<string, EvalEvent[]>();
  for (const e of events) {
    const arr = byActor.get(e.actor_id) ?? [];
    arr.push(e);
    byActor.set(e.actor_id, arr);
  }
  const out = new Map<string, Set<number>>();
  for (const [actor, evs] of byActor) {
    evs.sort((a, b) => a.ts.localeCompare(b.ts));
    const sw = new Set<number>();
    for (let i = 1; i < evs.length; i++) {
      if (keyOf(evs[i]) !== keyOf(evs[i - 1])) sw.add(i);
    }
    out.set(actor, sw);
  }
  return out;
}

export function boundaryF1(events: EvalEvent[], pred: Prediction): number {
  const evs = events.filter((e) => e.truth);
  const truthSw = switches(evs, (e) => e.truth!);
  const predSw = switches(evs, (e) => pred.get(e.id) ?? `none-${e.id}`);
  let tp = 0;
  let predTotal = 0;
  let truthTotal = 0;
  for (const [actor, tset] of truthSw) {
    const pset = predSw.get(actor) ?? new Set<number>();
    truthTotal += tset.size;
    predTotal += pset.size;
    const used = new Set<number>();
    for (const t of tset) {
      for (const cand of [t - 1, t, t + 1]) {
        if (pset.has(cand) && !used.has(cand)) {
          tp++;
          used.add(cand);
          break;
        }
      }
    }
  }
  const precision = predTotal ? tp / predTotal : 0;
  const recall = truthTotal ? tp / truthTotal : 0;
  return precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
}

// -- Normalized Damerau-Levenshtein sequence similarity -------------------------
export function damerauLevenshtein(a: string[], b: string[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + cost);
      }
    }
  }
  return d[m][n];
}

export function dlSequenceSimilarity(events: EvalEvent[], pred: Prediction): number {
  const evs = events.filter((e) => e.truth);
  const byTruth = new Map<string, EvalEvent[]>();
  for (const e of evs) {
    const arr = byTruth.get(e.truth!) ?? [];
    arr.push(e);
    byTruth.set(e.truth!, arr);
  }
  let weightedSum = 0;
  let totalWeight = 0;
  for (const [, members] of byTruth) {
    members.sort((a, b) => a.ts.localeCompare(b.ts));
    // pick predicted thread with max overlap
    const counts = new Map<string, number>();
    for (const e of members) {
      const p = pred.get(e.id) ?? `none-${e.id}`;
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    let bestPred = "";
    let bestCount = -1;
    for (const [p, c] of counts) if (c > bestCount) { bestCount = c; bestPred = p; }
    const predMembers = evs
      .filter((e) => (pred.get(e.id) ?? `none-${e.id}`) === bestPred)
      .sort((a, b) => a.ts.localeCompare(b.ts));
    const traceA = members.map((e) => e.canonical_action);
    const traceB = predMembers.map((e) => e.canonical_action);
    const dist = damerauLevenshtein(traceA, traceB);
    const sim = 1 - dist / Math.max(traceA.length, traceB.length, 1);
    weightedSum += sim * members.length;
    totalWeight += members.length;
  }
  return totalWeight ? weightedSum / totalWeight : 0;
}

// -- Pairwise Adjusted Rand Index ------------------------------------------------
function comb2(n: number): number {
  return (n * (n - 1)) / 2;
}

export function pairwiseAri(events: EvalEvent[], pred: Prediction): number {
  const evs = events.filter((e) => e.truth);
  const n = evs.length;
  if (n < 2) return 1;
  const truthCounts = new Map<string, number>();
  const predCounts = new Map<string, number>();
  const cell = new Map<string, number>();
  for (const e of evs) {
    const t = e.truth!;
    const p = pred.get(e.id) ?? `none-${e.id}`;
    truthCounts.set(t, (truthCounts.get(t) ?? 0) + 1);
    predCounts.set(p, (predCounts.get(p) ?? 0) + 1);
    const key = `${t}|||${p}`;
    cell.set(key, (cell.get(key) ?? 0) + 1);
  }
  let sumCell = 0;
  for (const c of cell.values()) sumCell += comb2(c);
  let sumTruth = 0;
  for (const c of truthCounts.values()) sumTruth += comb2(c);
  let sumPred = 0;
  for (const c of predCounts.values()) sumPred += comb2(c);
  const total = comb2(n);
  if (total === 0) return 1;
  const expected = (sumTruth * sumPred) / total;
  const max = (sumTruth + sumPred) / 2;
  const denom = max - expected;
  if (denom === 0) return 1;
  return (sumCell - expected) / denom;
}

// -- Variant Recall ----------------------------------------------------------------
export function variantRecall(events: EvalEvent[], pred: Prediction): number {
  const evs = events.filter((e) => e.truth);
  const byTruth = new Map<string, EvalEvent[]>();
  for (const e of evs) {
    const arr = byTruth.get(e.truth!) ?? [];
    arr.push(e);
    byTruth.set(e.truth!, arr);
  }
  let preserved = 0;
  let total = 0;
  for (const [, members] of byTruth) {
    const variantMembers = members.filter((m) => m.is_variant);
    if (variantMembers.length < 2) continue;
    total++;
    const counts = new Map<string, number>();
    for (const e of members) {
      const p = pred.get(e.id) ?? `none-${e.id}`;
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    let bestPred = "";
    let bestCount = -1;
    for (const [p, c] of counts) if (c > bestCount) { bestCount = c; bestPred = p; }
    const inBest = members.filter((e) => (pred.get(e.id) ?? `none-${e.id}`) === bestPred).length;
    const predTotal = evs.filter((e) => (pred.get(e.id) ?? `none-${e.id}`) === bestPred).length;
    const containment = inBest / members.length;
    const purity = predTotal ? inBest / predTotal : 0;
    if (containment >= 0.6 && purity >= 0.6) preserved++;
  }
  return total ? preserved / total : 1;
}
