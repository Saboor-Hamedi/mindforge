/**
 * @file src/features/editor/hooks/editorKeydownMotion.ts
 * @description Pure, DOM-free motion calculation helpers for fast Normal, Visual,
 * and Visual-Line j/k/h/l/Arrow navigation with guaranteed progress across folded blocks.
 */

export type FastNavDirection = 'down' | 'up' | 'left' | 'right';

export interface MotionLineSpan {
  number: number;
  from: number;
  to: number;
  length: number;
}

export interface MotionFoldBlock {
  startLine: number;
  endLine: number;
}

export interface FastNavInput {
  direction: FastNavDirection;
  curPos: number;
  curLine: MotionLineSpan;
  lineCount: number;
  desiredCol: number | null;
  isVisualChar: boolean;
  getLine: (lineNumber: number) => MotionLineSpan;
  getFoldedBlockAtLine: (lineNumber: number) => MotionFoldBlock | null;
}

export interface FastNavResult {
  nextCursor: number;
  nextDesiredCol: number | null;
}

export function keyToFastNavDirection(key: string): FastNavDirection | null {
  switch (key) {
    case 'j':
    case 'ArrowDown':
      return 'down';
    case 'k':
    case 'ArrowUp':
      return 'up';
    case 'h':
    case 'ArrowLeft':
      return 'left';
    case 'l':
    case 'ArrowRight':
      return 'right';
    default:
      return null;
  }
}

export function computeFastNavTarget(input: FastNavInput): FastNavResult {
  const {
    direction,
    curPos,
    curLine,
    lineCount,
    desiredCol,
    isVisualChar,
    getLine,
    getFoldedBlockAtLine,
  } = input;

  const curCol = Math.max(0, curPos - curLine.from);
  let nextCursor = curPos;
  let nextDesiredCol = desiredCol;

  if (direction === 'down') {
    const want = nextDesiredCol ?? curCol;
    nextDesiredCol = want;
    const fold = getFoldedBlockAtLine(curLine.number);
    let nextNum = (fold ? fold.endLine : curLine.number) + 1;
    // Guard against malformed fold metadata causing stalls or backward jumps
    if (nextNum <= curLine.number) nextNum = curLine.number + 1;
    if (nextNum <= lineCount) {
      const targetLine = getLine(nextNum);
      const maxCol = Math.max(0, targetLine.length - 1);
      nextCursor = targetLine.from + Math.min(want, targetLine.length > 0 ? maxCol : 0);
    }
  } else if (direction === 'up') {
    const want = nextDesiredCol ?? curCol;
    nextDesiredCol = want;
    if (curLine.number > 1) {
      const prevFold = getFoldedBlockAtLine(curLine.number - 1);
      let prevNum = prevFold ? prevFold.startLine : curLine.number - 1;
      // Guard against malformed fold metadata causing stalls or forward jumps
      if (prevNum >= curLine.number) prevNum = curLine.number - 1;
      const targetLine = getLine(Math.max(1, prevNum));
      const maxCol = Math.max(0, targetLine.length - 1);
      nextCursor = targetLine.from + Math.min(want, targetLine.length > 0 ? maxCol : 0);
    }
  } else if (direction === 'left') {
    nextCursor = Math.max(curLine.from, curPos - 1);
    nextDesiredCol = nextCursor - curLine.from;
  } else if (direction === 'right') {
    const maxPos = isVisualChar
      ? curLine.to
      : curLine.length > 0
        ? curLine.to - 1
        : curLine.from;
    nextCursor = Math.min(maxPos, curPos + 1);
    nextDesiredCol = nextCursor - curLine.from;
  }

  return { nextCursor, nextDesiredCol };
}
