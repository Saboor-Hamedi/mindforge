import { BacklinkItem, Note, OutlineHeading, WikiLinkMatch } from '../types';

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
      if (ti === 0 || t[ti - 1] === ' ' || t[ti - 1] === '-' || t[ti - 1] === '_') {
        score += 8;
      }
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? score : null;
}

export function extractWikilinks(text: string): WikiLinkMatch[] {
  const matches: WikiLinkMatch[] = [];
  const regex = /\[\[([^\[\]\n]+?)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const inner = m[1];
    const pipeIdx = inner.indexOf('|');
    const target = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
    const alias = pipeIdx >= 0 ? inner.slice(pipeIdx + 1).trim() : null;
    if (target) {
      matches.push({
        raw: m[0],
        target,
        alias,
        start: m.index,
        end: m.index + m[0].length,
      });
    }
  }
  return matches;
}

export function resolveWikilink(target: string, notes: Note[]): Note | undefined {
  const norm = target.trim().toLowerCase();
  return notes.find((n) => n.topic.trim().toLowerCase() === norm);
}

export function findBacklinks(activeTitle: string, notes: Note[], activeId: number | null): BacklinkItem[] {
  const targetNorm = activeTitle.trim().toLowerCase();
  if (!targetNorm) return [];
  const results: BacklinkItem[] = [];

  for (const note of notes) {
    if (activeId !== null && note.id === activeId) continue;
    const lines = note.body.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const links = extractWikilinks(lines[i]);
      if (links.some((l) => l.target.toLowerCase() === targetNorm)) {
        results.push({
          noteId: note.id,
          noteTitle: note.topic,
          snippet: lines[i].trim().slice(0, 120),
          lineNumber: i + 1,
        });
      }
    }
  }
  return results;
}

export function extractOutlineHeadings(text: string): OutlineHeading[] {
  const lines = text.split('\n');
  const headings: OutlineHeading[] = [];
  let inFence = false;
  let offset = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
    } else if (!inFence) {
      const m = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (m) {
        headings.push({
          level: m[1].length,
          text: m[2].replace(/[*_`]/g, '').trim(),
          lineIndex: i,
          charOffset: offset,
        });
      }
    }
    offset += line.length + 1;
  }
  return headings;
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
