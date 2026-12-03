/**
 * Fuzzy string similarity (0–100), matching rapidfuzz's ratio,
 * token_sort_ratio and token_set_ratio: 100 × (1 − indel distance / total length).
 */
function lcsLength(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  let prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, cur[j - 1]!);
    }
    prev = cur;
  }
  return prev[b.length]!;
}

export function ratio(a: string, b: string): number {
  const total = a.length + b.length;
  if (total === 0) return 100;
  return (100 * 2 * lcsLength(a, b)) / total;
}

const tokens = (s: string) => s.split(/\s+/).filter(Boolean);

export function tokenSortRatio(a: string, b: string): number {
  return ratio(tokens(a).sort().join(" "), tokens(b).sort().join(" "));
}

export function tokenSetRatio(a: string, b: string): number {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  const inter = [...ta].filter((t) => tb.has(t)).sort();
  const diffAb = [...ta].filter((t) => !tb.has(t)).sort();
  const diffBa = [...tb].filter((t) => !ta.has(t)).sort();
  // One name's tokens are all inside the other's: a full match.
  if (inter.length && (!diffAb.length || !diffBa.length)) return 100;
  const sect = inter.join(" ");
  const ab = [sect, diffAb.join(" ")].filter(Boolean).join(" ");
  const ba = [sect, diffBa.join(" ")].filter(Boolean).join(" ");
  return Math.max(sect ? ratio(sect, ab) : 0, sect ? ratio(sect, ba) : 0, ratio(ab, ba));
}
