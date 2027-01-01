/**
 * @file src/features/editor/cm6/stickyScrollExtension.ts
 * @description Pure enclosing-scope detector for Sticky Scroll headers in CodeEditor.
 * Finds up to `maxDepth` outer class/function/block declarations enclosing the top visible line.
 */
export interface StickyScope {
  line: number; // 1-based line number
  text: string;
  indent: number;
}

const SCOPE_LINE_RE =
  /^\s*(?:export\s+)?(?:default\s+)?(?:public\s+|private\s+|protected\s+|static\s+|readonly\s+)?(?:async\s+)?(?:(?:function|class|def|interface|enum|struct|impl|fn|local\s+function)\b|type\s+\w+\s*=|(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*(?:async\s+)?\([^)]*\)\s*=>|(?!if\b|for\b|while\b|switch\b|catch\b|return\b)[A-Za-z_$][\w$]*\s*\([^)]*\)\s*(?::[^{]+)?\{\s*$)/;

export function getEnclosingScopesAtLine(
  source: string,
  topLine1Based: number,
  maxDepth = 3
): StickyScope[] {
  if (topLine1Based <= 1) return [];
  const lines = source.split('\n');
  const limit = Math.min(topLine1Based - 1, lines.length);
  const stack: StickyScope[] = [];

  for (let i = 0; i < limit; i++) {
    const raw = lines[i];
    if (!raw.trim()) continue;
    const indent = raw.search(/\S/);
    if (indent < 0) continue;

    // Pop scopes that are at same or deeper indent when a new outer statement starts
    while (stack.length > 0 && indent <= stack[stack.length - 1].indent) {
      const trimmed = raw.trim();
      if (trimmed.startsWith('}') || trimmed === 'end' || trimmed === 'elif' || trimmed === 'else:' || trimmed === 'except:') {
        stack.pop();
        break;
      }
      stack.pop();
    }

    if (SCOPE_LINE_RE.test(raw)) {
      stack.push({
        line: i + 1,
        text: raw.trim().slice(0, 96),
        indent,
      });
    }
  }

  return stack.slice(-maxDepth);
}
