/**
 * @file src/features/editor/utils/signatureHelp.ts
 * @description Fast, zero-IPC signature help resolver that extracts the active call name
 * and 0-based active parameter index on `(` and `,` for instant parameter hints.
 */

export interface SignatureInfo {
  label: string;
  params: string[];
  doc: string;
}

const BUILTIN_SIGNATURES: Record<string, SignatureInfo> = {
  print: {
    label: 'print(*values, sep=" ", end="\\n")',
    params: ['*values', 'sep=" "', 'end="\\n"'],
    doc: 'Print objects to the text stream.',
  },
  len: { label: 'len(obj)', params: ['obj'], doc: 'Return the number of items in a container.' },
  range: {
    label: 'range(start, stop, step=1)',
    params: ['start', 'stop', 'step=1'],
    doc: 'Return an immutable sequence of integers.',
  },
  open: {
    label: 'open(file, mode="r", encoding=None)',
    params: ['file', 'mode="r"', 'encoding=None'],
    doc: 'Open file and return a corresponding stream.',
  },
  enumerate: {
    label: 'enumerate(iterable, start=0)',
    params: ['iterable', 'start=0'],
    doc: 'Return an enumerate object yielding (index, value) pairs.',
  },
  sorted: {
    label: 'sorted(iterable, key=None, reverse=False)',
    params: ['iterable', 'key=None', 'reverse=False'],
    doc: 'Return a new sorted list from items in iterable.',
  },
  log: {
    label: 'console.log(...data)',
    params: ['...data'],
    doc: 'Outputs a message to the console.',
  },
  fetch: {
    label: 'fetch(input, init?)',
    params: ['input', 'init?'],
    doc: 'Starts the process of fetching a resource from the network.',
  },
  setTimeout: {
    label: 'setTimeout(handler, timeout?, ...args)',
    params: ['handler', 'timeout?', '...args'],
    doc: 'Calls a function after a specified delay in milliseconds.',
  },
  addEventListener: {
    label: 'addEventListener(type, listener, options?)',
    params: ['type', 'listener', 'options?'],
    doc: 'Sets up a listener for the specified event type.',
  },
  querySelector: {
    label: 'querySelector(selectors)',
    params: ['selectors'],
    doc: 'Returns the first Element matching the CSS selector.',
  },
  slice: {
    label: 'slice(start?, end?)',
    params: ['start?', 'end?'],
    doc: 'Returns a shallow copy of a portion of an array or string.',
  },
  map: {
    label: 'map(callbackfn, thisArg?)',
    params: ['callbackfn', 'thisArg?'],
    doc: 'Transforms every element using the provided callback.',
  },
  filter: {
    label: 'filter(predicate, thisArg?)',
    params: ['predicate', 'thisArg?'],
    doc: 'Returns elements matching the predicate.',
  },
};

export interface ActiveSignatureResult {
  name: string;
  activeParam: number;
  info: SignatureInfo;
}

/** Finds the innermost unclosed function call on `lineBefore` and its active parameter index. */
export function resolveSignatureAtLine(lineBefore: string): ActiveSignatureResult | null {
  let depth = 0;
  let commaCount = 0;
  let openParenIdx = -1;

  for (let i = lineBefore.length - 1; i >= 0; i--) {
    const ch = lineBefore[i];
    if (ch === ')') {
      depth++;
    } else if (ch === '(') {
      if (depth === 0) {
        openParenIdx = i;
        break;
      }
      depth--;
    } else if (ch === ',' && depth === 0) {
      commaCount++;
    }
  }
  if (openParenIdx <= 0) return null;

  const beforeParen = lineBefore.slice(0, openParenIdx);
  const nameMatch = beforeParen.match(/([A-Za-z_$][A-Za-z0-9_$]*)\s*$/);
  if (!nameMatch) return null;
  const name = nameMatch[1];
  const info = BUILTIN_SIGNATURES[name];
  if (!info) return null;

  return {
    name,
    activeParam: Math.min(commaCount, Math.max(0, info.params.length - 1)),
    info,
  };
}
