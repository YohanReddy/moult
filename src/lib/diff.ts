export type DiffLine = { type: "equal" | "add" | "remove"; text: string; oldLine?: number; newLine?: number };

/** Above this many cell comparisons the diff falls back to "everything changed". */
const MAX_CELLS = 4_000_000;

/**
 * Line diff of two texts by longest common subsequence. Revisions are short documents, so the
 * quadratic table is cheap; very large inputs degrade to a full replacement instead of hanging.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  // A trailing newline is not a line of its own; without this, one side ending in "\n" shows a phantom added line.
  const a = before.replace(/\n+$/, "").split("\n");
  const b = after.replace(/\n+$/, "").split("\n");
  if (a.length * b.length > MAX_CELLS) {
    return [
      ...a.map((text, i): DiffLine => ({ type: "remove", text, oldLine: i + 1 })),
      ...b.map((text, i): DiffLine => ({ type: "add", text, newLine: i + 1 })),
    ];
  }

  // lcs[i][j] = length of the LCS of a[i..] and b[j..]
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ type: "equal", text: a[i], oldLine: i + 1, newLine: j + 1 });
      i += 1;
      j += 1;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      out.push({ type: "remove", text: a[i], oldLine: i + 1 });
      i += 1;
    } else {
      out.push({ type: "add", text: b[j], newLine: j + 1 });
      j += 1;
    }
  }
  for (; i < a.length; i += 1) out.push({ type: "remove", text: a[i], oldLine: i + 1 });
  for (; j < b.length; j += 1) out.push({ type: "add", text: b[j], newLine: j + 1 });
  return out;
}
