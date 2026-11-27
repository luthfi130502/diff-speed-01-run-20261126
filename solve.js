// A faster drop-in for makefun-diff 1.0.0.
//
// The answer for one case is make.fun's own patch of { old, new }: the common
// line prefix, then the common line suffix, then Myers's greedy search over
// what is left, with the deletion winning every tie, and the patch written
// with 3 lines of context around each change run. This module reaches the
// same edit script as the reference, but without its per-step objects: lines
// are interned to small integers once, the search keeps the furthest x
// reached on each diagonal in one Int32Array per edit count (a dead diagonal
// is -1), the middle slices are copied with sentinel tails so the snake
// needs no bounds checks, the search is run inside the diagonal band a
// shortest path can use, and the script is recovered afterwards by walking
// those rows back down.
//
// Lines: a text is cut after every "\n" and a last line with no "\n" is a
// line too. Two lines are equal only when they are the same code units,
// newline or its absence included, so an interned id carries one extra bit
// for the bare final line.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/**
 * The edit script of A[0..N) into B[0..M) as runs [kind, count], kind 0 keep,
 * 1 delete, 2 insert, in order. The forward pass stores, for every edit
 * count d, the furthest old-line count reached on each diagonal k = x - y;
 * the first (d, k) whose snake reaches both ends is the script, and the
 * walk back down re-derives each step's choice with the same rule the
 * forward pass used: a deletion is a candidate only while an old line is
 * left to delete, an insertion only while a new line is left to insert, and
 * the deletion wins when both reach the same old-line count.
 *
 * Dg bounds the search: only diagonals with |k - (N - M)| <= Dg - d are
 * computed at step d. A shortest path of length D can only use those, so
 * when Dg >= D the banded search returns exactly the unbanded script; when
 * it finds nothing, Dg < D and the caller retries with a larger Dg.
 */
function myersRuns(A, N, B, M, Dg) {
  // Padded copies: Ap[N] = -1 and Bp[M] = -2 can never equal a real id
  // (>= 0) or each other, so the snake is one comparison per step.
  const Ap = new Int32Array(N + 1);
  Ap.set(A);
  Ap[N] = -1;
  const Bp = new Int32Array(M + 1);
  Bp.set(B);
  Bp[M] = -2;
  const Kf = N - M;

  const forward = () => {
    const limit = Math.min(Dg, N + M);
    const Vs = [];
    let x = 0;
    let y = 0;
    while (Ap[x] === Bp[y]) { x++; y++; }
    const first = new Int32Array(1);
    first[0] = x;
    Vs.push(first);
    if (x === N && y === M) return { Vs, D: 0, K: 0 };
    for (let d = 1; d <= limit; d++) {
      const prev = Vs[d - 1];
      const cur = new Int32Array(d + 1);
      Vs.push(cur);
      const kLo = Math.max(-d, Kf - (Dg - d));
      const kHi = Math.min(d, Kf + (Dg - d));
      const jLo = Math.ceil((kLo + d) / 2);
      const jHi = Math.floor((kHi + d) / 2);
      for (let j = jLo; j <= jHi; j++) {
        const k = 2 * j - d;
        let xDel = -1;
        let xIns = -1;
        if (j > 0) {
          const v = prev[j - 1];
          if (v >= 0 && v < N) xDel = v + 1;
        }
        if (j < d) {
          const v = prev[j];
          if (v >= 0 && v - k <= M) xIns = v;
        }
        if (xDel < 0 && xIns < 0) {
          cur[j] = -1;
          continue;
        }
        let xx = xDel >= xIns ? xDel : xIns;
        let yy = xx - k;
        while (Ap[xx] === Bp[yy]) { xx++; yy++; }
        cur[j] = xx;
        if (xx === N && yy === M) return { Vs, D: d, K: k };
      }
    }
    return null;
  };

  let found = forward();
  if (found === null) {
    // The band was too narrow: the true distance is above Dg. Retry with
    // the widest band, which always contains a shortest path.
    Dg = N + M;
    found = forward();
    if (found === null) throw new Error('makefun-diff: the search ended without reaching both ends');
  }
  const { Vs, D, K } = found;

  // Walk back down from (D, K) at (N, M), re-deriving each step.
  const rev = [];
  const push = (kind, count) => {
    if (count <= 0) return;
    const last = rev[rev.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else rev.push([kind, count]);
  };
  let d = D;
  let k = K;
  let x = N;
  while (d > 0) {
    const prev = Vs[d - 1];
    const j = (k + d) >> 1;
    let xDel = -1;
    let xIns = -1;
    if (j > 0) {
      const v = prev[j - 1];
      if (v >= 0 && v < N) xDel = v + 1;
    }
    if (j < d) {
      const v = prev[j];
      if (v >= 0 && v - k <= M) xIns = v;
    }
    const del = xDel >= 0 && (xIns < 0 || xDel >= xIns);
    const xPre = del ? xDel : xIns;
    push(KEEP, x - xPre);
    push(del ? DEL : INS, 1);
    if (del) {
      k = k - 1;
      x = prev[j - 1];
    } else {
      k = k + 1;
      x = prev[j];
    }
    d--;
  }
  push(KEEP, x);
  rev.reverse();
  return rev;
}

/**
 * One patch line: its op, the line, a newline, and "%" on a line of its own
 * when the line had no newline. Pieces are pushed, never joined early.
 */
function pushLine(out, op, part, bare) {
  out.push(op, part, bare ? '\n%\n' : '\n');
}

/**
 * make.fun's own patch of input.old into input.new, as one string.
 */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const pa = input.old.split('\n');
  const pb = input.new.split('\n');
  const bareA = pa[pa.length - 1] !== '';
  const bareB = pb[pb.length - 1] !== '';
  const n = pa.length - (bareA ? 0 : 1);
  const m = pb.length - (bareB ? 0 : 1);

  // Intern each distinct line part once; the id's low bit marks the bare
  // final line, so two lines are equal exactly when their ids match.
  const ids = new Map();
  let nextId = 0;
  const A = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let id = ids.get(pa[i]);
    if (id === undefined) {
      id = nextId++;
      ids.set(pa[i], id);
    }
    A[i] = id * 2 + (i === n - 1 && bareA ? 1 : 0);
  }
  const B = new Int32Array(m);
  for (let j = 0; j < m; j++) {
    let id = ids.get(pb[j]);
    if (id === undefined) {
      id = nextId++;
      ids.set(pb[j], id);
    }
    B[j] = id * 2 + (j === m - 1 && bareB ? 1 : 0);
  }

  // A lower bound on the edit distance: n + m - 2 * (lines the two texts
  // share by value). The common prefix and suffix cancel out of it, so it
  // bounds the middle slices' distance too. The band is set 2500 above it:
  // far past the gap this bound leaves on these cases, and the search falls
  // back to the widest band if the guess ever falls short.
  const cnt = new Int32Array(nextId * 2);
  for (let i = 0; i < n; i++) cnt[A[i]]++;
  let matched = 0;
  for (let j = 0; j < m; j++) {
    if (cnt[B[j]] > 0) {
      matched++;
      cnt[B[j]]--;
    }
  }
  const dLower = n + m - 2 * matched;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const mid = myersRuns(A.subarray(prefix, n - suffix), n - prefix - suffix, B.subarray(prefix, m - suffix), m - prefix - suffix, dLower + 2500);

  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const kind = runs[i][0];
    const count = runs[i][1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DEL) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 6 kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) pushLine(out, '=', pa[at], at === n - 1 && bareA);
      for (let i = 0; i < c.dels; i++) pushLine(out, '-', pa[c.o + i], c.o + i === n - 1 && bareA);
      for (let i = 0; i < c.ins; i++) pushLine(out, '+', pb[c.p + i], c.p + i === m - 1 && bareB);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) pushLine(out, '=', pa[at], at === n - 1 && bareA);
  }
  return out.join('');
}
