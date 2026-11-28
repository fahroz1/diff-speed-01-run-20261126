// Fast drop-in for makefun-diff 1.0.0.
//
// Same answer, same tie-breaks, much less work. The design:
//
// - A text is split on "\n" and the raw parts are compared directly; a line
//   is a part plus whether it ends with "\n" (only the last part of a text
//   may not), so no line string is ever built or interned.
// - The common prefix and suffix are trimmed, then Myers's greedy search
//   runs on the remaining lines. Its V rows are one small Int32Array per
//   depth, so the search allocates no heap object per step, and the previous
//   row is hoisted out of the diagonal loop.
// - No edit script is built during the search: the script is rebuilt
//   afterwards by walking the stored V rows back down, replaying the exact
//   forward rule (furthest into the old text wins; a deletion wins a tie; a
//   step past either text's end is no candidate; no edge diagonal pruned).
// - The patch writer follows the same hunk rule as the reference: 3 kept
//   lines of context, runs at most 6 kept lines apart share a hunk,
//   deletions before insertions inside a run, "%" after a line that ends
//   its text with no newline.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/** A V value no real path ever has: "diagonal not reached". */
const NONE = -2;

/**
 * Whether line i of one text equals line j of the other. Lines are parts
 * of a split on "\n"; two lines are equal only when they are the same code
 * units, newline or its absence included. A part has its "\n" exactly when
 * it is not its text's last part, so the bound is the parts array's length.
 */
function linesEqual(ap, ai, bp, bi) {
  return ap[ai] === bp[bi] && (ai < ap.length - 1) === (bi < bp.length - 1);
}

/**
 * Myers's greedy search over a[a0..a0+n) into b[b0..b0+m) (plain arrays of
 * line parts), returning the edit runs [{kind, count}] in order. The V
 * history is kept as one small Int32Array row per depth, so the script can
 * be backtracked afterwards without any heap object per search step.
 */
function editRuns(a, a0, n, b, b0, m) {
  if (n === 0 && m === 0) return [];

  // The bare last line of each text, as an absolute index, or -1 when the
  // text ends with "\n": every other line has its "\n". The snake's first
  // check compares string lengths (a header load, no content scan): most
  // line pairs differ in length and are rejected there, and only
  // equal-length pairs pay for a content compare; the bare-line check
  // runs only when the contents already match.
  const aBare = a[a.length - 1] === '' ? -1 : a.length - 1;
  const bBare = b[b.length - 1] === '' ? -1 : b.length - 1;

  // Vs[d][k + d] is the furthest old position reached on diagonal k at
  // depth d, NONE when that diagonal was not reached.
  const Vs = [];
  let row = new Int32Array(1);
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m) {
    const ai = a0 + x + 1;
    const bi = b0 + y + 1;
    const sa = a[ai];
    const sb = b[bi];
    if (sa.length !== sb.length || sa !== sb || (ai === aBare) !== (bi === bBare)) break;
    x++; y++;
  }
  row[0] = x;
  Vs.push(row);
  let D = 0;
  let kf = 0;
  if (!(x + 1 >= n && y + 1 >= m)) {
    outer: for (let d = 1; d <= n + m; d++) {
      row = new Int32Array(2 * d + 1);
      row.fill(NONE);
      const prev = Vs[d - 1];
      // Edge diagonal k = -d: only an insertion can reach it.
      {
        const ad = prev[0];
        if (ad !== NONE && ad + d < m) {
          let xx = ad;
          let yy = xx + d;
          while (xx + 1 < n && yy + 1 < m) {
            const ai = a0 + xx + 1;
            const bi = b0 + yy + 1;
            const sa = a[ai];
            const sb = b[bi];
            if (sa.length !== sb.length || sa !== sb || (ai === aBare) !== (bi === bBare)) break;
            xx++; yy++;
          }
          row[0] = xx;
          if (xx + 1 >= n && yy + 1 >= m) { D = d; kf = -d; Vs.push(row); break outer; }
        }
      }
      // Inner diagonals: both neighbours exist, no edge test per step.
      for (let j = 2; j <= 2 * d - 2; j += 2) {
        const k = j - d;
        const rm = prev[j - 2];
        const ad = prev[j];
        const canRemove = rm !== NONE && rm + 1 < n;
        const canAdd = ad !== NONE && ad - k < m;
        if (!canRemove && !canAdd) continue;
        const byDel = canRemove ? rm + 1 : NONE;
        const byIns = canAdd ? ad : NONE;
        // Deletion wins the tie, exactly as the reference does.
        let xx = byDel >= byIns ? byDel : byIns;
        let yy = xx - k;
        while (xx + 1 < n && yy + 1 < m) {
          const ai = a0 + xx + 1;
          const bi = b0 + yy + 1;
          const sa = a[ai];
          const sb = b[bi];
          if (sa.length !== sb.length || sa !== sb || (ai === aBare) !== (bi === bBare)) break;
          xx++; yy++;
        }
        row[j] = xx;
        if (xx + 1 >= n && yy + 1 >= m) { D = d; kf = k; Vs.push(row); break outer; }
      }
      // Edge diagonal k = d: only a deletion can reach it.
      {
        const rm = prev[2 * d - 2];
        if (rm !== NONE && rm + 1 < n) {
          let xx = rm + 1;
          let yy = xx - d;
          while (xx + 1 < n && yy + 1 < m) {
            const ai = a0 + xx + 1;
            const bi = b0 + yy + 1;
            const sa = a[ai];
            const sb = b[bi];
            if (sa.length !== sb.length || sa !== sb || (ai === aBare) !== (bi === bBare)) break;
            xx++; yy++;
          }
          row[2 * d] = xx;
          if (xx + 1 >= n && yy + 1 >= m) { D = d; kf = d; Vs.push(row); break outer; }
        }
      }
      Vs.push(row);
    }
  }

  // Backtrack: at depth d on diagonal k, replay the forward choice from
  // the stored rows, then count the snake that followed it. Reversed.
  const rev = [];
  const pushRev = (kind, count) => {
    if (count <= 0) return;
    const top = rev[rev.length - 1];
    if (top !== undefined && top.kind === kind) top.count += count;
    else rev.push({ kind, count });
  };
  let k = kf;
  x = Vs[D][k + D];
  for (let d = D; d >= 1; d--) {
    const prev = Vs[d - 1];
    const j = k + d;
    const rm = k > -d ? prev[j - 2] : NONE;
    const ad = k < d ? prev[j] : NONE;
    const canRemove = rm !== NONE && rm + 1 < n;
    const canAdd = ad !== NONE && ad - k < m;
    const byDel = canRemove ? rm + 1 : NONE;
    const byIns = canAdd ? ad : NONE;
    const del = byDel >= byIns;
    const xe = del ? byDel : byIns;
    pushRev(KEEP, x - xe);
    pushRev(del ? DEL : INS, 1);
    if (del) { k = k - 1; x = rm; } else { k = k + 1; x = ad; }
  }
  pushRev(KEEP, x + 1);
  rev.reverse();
  return rev;
}

/** One patch line: op, the line, a newline, and "%" when the line had none. */
function written(op, parts, i) {
  const line = parts[i];
  return i < parts.length - 1 ? op + line + '\n' : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input { old, new }. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const ap = input.old.split('\n');
  const bp = input.new.split('\n');
  // A text's lines are its parts except a trailing empty part, which is
  // just the "\n" of the line before it; the empty text has no lines.
  const n = ap[ap.length - 1] === '' ? ap.length - 1 : ap.length;
  const m = bp[bp.length - 1] === '' ? bp.length - 1 : bp.length;

  let prefix = 0;
  while (prefix < n && prefix < m && linesEqual(ap, prefix, bp, prefix)) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && linesEqual(ap, n - 1 - suffix, bp, m - 1 - suffix)) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  if (n - prefix - suffix > 0 || m - prefix - suffix > 0) {
    runs.push(...editRuns(ap, prefix, n - prefix - suffix, bp, prefix, m - prefix - suffix));
  }
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // Change runs: stretches of deletions/insertions between kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.kind === KEEP) { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DEL) { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }

  // Hunks: change runs at most 6 kept lines apart share one.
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
      for (; at < c.o; at++) out.push(written('=', ap, at));
      for (let j = 0; j < c.dels; j++) out.push(written('-', ap, c.o + j));
      for (let j = 0; j < c.ins; j++) out.push(written('+', bp, c.p + j));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', ap, at));
  }
  return out.join('');
}
