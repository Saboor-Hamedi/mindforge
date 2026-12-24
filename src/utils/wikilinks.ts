export function fuzzyScore(query: string, target: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = target.toLowerCase();
  const exactIdx = t.indexOf(q);
  if (exactIdx !== -1) {
    return 1000 - exactIdx * 5 - (t.length - q.length);
  }
  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
      consecutive++;
      score += 10 + consecutive * 4;
      if (ti === 0 || t[ti - 1] === ' ' || t[ti - 1] === '-' || t[ti - 1] === '_' || t[ti - 1] === '/') {
        score += 8;
      }
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? score : null;
}

export function getRowCol(text: string, cursor: number): { row: number; col: number } {
  const clamped = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, clamped);
  const lines = before.split('\n');
  return {
    row: lines.length,
    col: lines[lines.length - 1].length + 1,
  };
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}
