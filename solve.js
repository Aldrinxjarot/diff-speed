// solve.js — a fast drop-in replacement for makefun-diff 1.0.0.
//
// run(input) takes a case's input { old, new } (two texts) and returns
// makefun-diff's patch of it as one string:
//
//   makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I
//   @ os ol ns nl
//   = kept line / - deleted line / + inserted line
//   ...
//
// The rule it reproduces, exactly:
// - A text is cut into lines after every "\n" ("\n" is the only separator,
//   a "\r" belongs to its line, and a final line with no "\n" is a line
//   too). Two lines are equal only when they are the same code units,
//   trailing newline or its absence included.
// - The edit script keeps the common prefix of the lines, then the common
//   suffix of the lines left. Between them it is Myers's greedy search:
//   on every diagonal it keeps the path that reaches furthest into the
//   old text, and when a deletion and an insertion reach the same point
//   it keeps the deletion's path. Every run of lines equal in both texts
//   (a snake) is followed as far as it goes, and the first path to reach
//   both ends is the script.
// - The patch groups the changes into hunks: each run of changes shows up
//   to 3 kept lines before and after it, two runs at most 6 kept lines
//   apart share a hunk, and inside a run the deletions print before the
//   insertions. A covered line that ends its text with no newline is
//   written with one and followed by a line holding only "%". Identical
//   texts produce the header line alone.
//
// How it is fast: lines are interned to integer ids once, so every
// comparison in the search is an integer comparison; the search itself is
// the classic furthest-point sweep over typed arrays, one snapshot row
// per edit count, backtracked with the same choice rule that built it;
// and the patch is assembled in one pass over two flag arrays.

const CONTEXT = 3;

/** Cut a text into its lines, each with its "\n" when it has one. */
function splitLines(text) {
  const lines = [];
  let start = 0;
  const len = text.length;
  while (start < len) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) {
      lines.push(text.slice(start));
      break;
    }
    lines.push(text.slice(start, nl + 1));
    start = nl + 1;
  }
  return lines;
}

/** How many lines a text holds, without building them. */
function countLines(text) {
  let count = 0;
  let at = -1;
  while ((at = text.indexOf('\n', at + 1)) !== -1) count++;
  if (text.length > 0 && !text.endsWith('\n')) count++;
  return count;
}

/**
 * Myers's greedy search over the middle slices a[0..n) and b[0..m)
 * (integer line ids). Marks delFlag[i] for every deleted old line and
 * insFlag[j] for every inserted new line. The caller has trimmed the
 * common prefix and suffix, so a[0] !== b[0] and a[n-1] !== b[m-1]
 * whenever both sides are non-empty.
 */
function searchMiddle(a, n, b, m, delFlag, insFlag) {
  // Snapshot rows: snaps[d] holds, for each diagonal k = x - y in
  // -d..d (step 2), the furthest x reached with d edits, or -1 when no
  // live path sits on that diagonal. Row d is indexed by k + d.
  let seed = 0;
  while (seed < n && seed < m && a[seed] === b[seed]) seed++;
  const snaps = [new Int32Array([seed])];
  const target = n - m;
  let depth = -1;

  for (let d = 1; depth < 0; d++) {
    const prev = snaps[d - 1];
    const row = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) {
      // The two ways onto diagonal k: a deletion steps from diagonal
      // k - 1 (one more old line), an insertion from diagonal k + 1
      // (one more new line). A step may not pass either text's end.
      let canDel = false;
      let canIns = false;
      let delX = 0;
      let insX = 0;
      if (k > -d) {
        const px = prev[k + d - 2];
        if (px >= 0 && px < n) {
          canDel = true;
          delX = px + 1;
        }
      }
      if (k < d) {
        const px = prev[k + d];
        if (px >= 0 && px - (k + 1) < m) {
          canIns = true;
          insX = px;
        }
      }
      if (!canDel && !canIns) {
        row[k + d] = -1;
        continue;
      }
      // Keep whichever reaches furthest into the old text; an insertion
      // wins only when it reaches strictly further, so a tie — both
      // reaching the same point — keeps the deletion's path.
      let x = canIns && (!canDel || insX > delX) ? insX : delX;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      row[k + d] = x;
      if (k === target && x === n) {
        depth = d;
        break;
      }
    }
    snaps.push(row);
  }

  // Backtrack from (n, m): at each depth, re-derive the choice the
  // forward pass made on that diagonal from the previous row, mark the
  // stepped-over line, and continue from the predecessor's point (the
  // snake in between is all matches and needs no mark).
  let x = n;
  let y = m;
  for (let d = depth; d >= 1; d--) {
    const k = x - y;
    const prev = snaps[d - 1];
    let canDel = false;
    let canIns = false;
    let delX = 0;
    let insX = 0;
    if (k > -d) {
      const px = prev[k + d - 2];
      if (px >= 0 && px < n) {
        canDel = true;
        delX = px + 1;
      }
    }
    if (k < d) {
      const px = prev[k + d];
      if (px >= 0 && px - (k + 1) < m) {
        canIns = true;
        insX = px;
      }
    }
    if (canIns && (!canDel || insX > delX)) {
      const px = prev[k + d];
      insFlag[px - (k + 1)] = 1;
      x = px;
      y = px - (k + 1);
    } else {
      const px = prev[k + d - 2];
      delFlag[px] = 1;
      x = px;
      y = px - (k - 1);
    }
  }
}

/** makefun-diff's patch of input { old, new }, as one string. */
export function run(input) {
  const oldText = input.old;
  const newText = input.new;

  if (oldText === newText) {
    const n = countLines(oldText);
    return `makefun-diff/1 old=${n} new=${n} hunks=0 deleted=0 inserted=0\n`;
  }

  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const N = oldLines.length;
  const M = newLines.length;

  // Intern every line to an integer id; equal ids are equal lines.
  const ids = new Map();
  let nextId = 0;
  const a = new Int32Array(N);
  const b = new Int32Array(M);
  for (let i = 0; i < N; i++) {
    const line = oldLines[i];
    let id = ids.get(line);
    if (id === undefined) {
      id = nextId++;
      ids.set(line, id);
    }
    a[i] = id;
  }
  for (let j = 0; j < M; j++) {
    const line = newLines[j];
    let id = ids.get(line);
    if (id === undefined) {
      id = nextId++;
      ids.set(line, id);
    }
    b[j] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let pre = 0;
  while (pre < N && pre < M && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < N - pre && suf < M - pre && a[N - 1 - suf] === b[M - 1 - suf]) suf++;
  const n = N - pre - suf;
  const m = M - pre - suf;

  const delFlag = new Uint8Array(N);
  const insFlag = new Uint8Array(M);
  if (n === 0) {
    for (let j = pre; j < M - suf; j++) insFlag[j] = 1;
  } else if (m === 0) {
    for (let i = pre; i < N - suf; i++) delFlag[i] = 1;
  } else {
    searchMiddle(
      a.subarray(pre, pre + n),
      n,
      b.subarray(pre, pre + m),
      m,
      delFlag.subarray(pre, pre + n),
      insFlag.subarray(pre, pre + m),
    );
  }

  // Walk the flags into alternating segments: keeps (old and new lines
  // matched in order) and changes (some deletions, some insertions).
  const segs = [];
  let deleted = 0;
  let inserted = 0;
  let i = 0;
  let j = 0;
  while (i < N || j < M) {
    if (i < N && j < M && delFlag[i] === 0 && insFlag[j] === 0) {
      const oi = i;
      const ni = j;
      while (i < N && j < M && delFlag[i] === 0 && insFlag[j] === 0) {
        i++;
        j++;
      }
      segs.push({ keep: true, oi, ni, len: i - oi });
    } else {
      const oi = i;
      const ni = j;
      while ((i < N && delFlag[i] === 1) || (j < M && insFlag[j] === 1)) {
        if (i < N && delFlag[i] === 1) {
          i++;
          deleted++;
        }
        if (j < M && insFlag[j] === 1) {
          j++;
          inserted++;
        }
      }
      segs.push({ keep: false, oi, ni, dlen: i - oi, ilen: j - ni });
    }
  }

  // Group the changes into hunks: change segments whose separating keep
  // run is at most 2 * CONTEXT lines share a hunk.
  const parts = [];
  let hunks = 0;
  let s = 0;
  while (s < segs.length) {
    if (segs[s].keep) {
      s++;
      continue;
    }
    // The hunk's first change is segs[s]; extend over merged changes.
    let last = s;
    while (
      last + 2 < segs.length &&
      segs[last + 1].keep &&
      segs[last + 1].len <= 2 * CONTEXT &&
      !segs[last + 2].keep
    ) {
      last += 2;
    }
    // Leading context: the tail of the keep segment just before, if any.
    let leadOi = segs[s].oi;
    let leadNi = segs[s].ni;
    let leadLen = 0;
    if (s > 0 && segs[s - 1].keep) {
      leadLen = Math.min(CONTEXT, segs[s - 1].len);
      leadOi -= leadLen;
      leadNi -= leadLen;
    }
    // Trailing context: the head of the keep segment just after, if any.
    let trailLen = 0;
    if (last + 1 < segs.length && segs[last + 1].keep) {
      trailLen = Math.min(CONTEXT, segs[last + 1].len);
    }
    const endOi = segs[last].oi + segs[last].dlen;
    const endNi = segs[last].ni + segs[last].ilen;
    const ol = endOi - leadOi + trailLen;
    const nl = endNi - leadNi + trailLen;
    parts.push(`@ ${leadOi + 1} ${ol} ${leadNi + 1} ${nl}\n`);
    hunks++;
    const emit = (mark, line) => {
      if (line.endsWith('\n')) {
        parts.push(mark + line);
      } else {
        parts.push(`${mark}${line}\n%\n`);
      }
    };
    for (let t = 0; t < leadLen; t++) emit('=', oldLines[leadOi + t]);
    for (let g = s; g <= last; g++) {
      const seg = segs[g];
      if (seg.keep) {
        for (let t = 0; t < seg.len; t++) emit('=', oldLines[seg.oi + t]);
      } else {
        for (let t = 0; t < seg.dlen; t++) emit('-', oldLines[seg.oi + t]);
        for (let t = 0; t < seg.ilen; t++) emit('+', newLines[seg.ni + t]);
      }
    }
    for (let t = 0; t < trailLen; t++) emit('=', oldLines[endOi + t]);
    s = last + 1;
  }

  const header = `makefun-diff/1 old=${N} new=${M} hunks=${hunks} deleted=${deleted} inserted=${inserted}\n`;
  return header + parts.join('');
}
