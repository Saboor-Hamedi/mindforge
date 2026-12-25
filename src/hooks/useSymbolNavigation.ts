import { useCallback } from 'react';
import { FileWithPath } from '../types';
import {
  findSymbolDefinitions,
  findSymbolReferences,
  getIdentifierAtOffset,
  SymbolLocation,
} from '../utils/symbolNav';

interface UseSymbolNavigationOptions {
  activeFile: FileWithPath | null;
  activeFileId: string | null;
  cursor: number;
  files: FileWithPath[];
  excludePatterns: string[];
  navHistoryRef: React.MutableRefObject<Array<{ fileId: string; offset: number }>>;
  setReferencesPeek: React.Dispatch<
    React.SetStateAction<{ symbol: string; title: string; items: SymbolLocation[] } | null>
  >;
  openFileById: (fileId: string, jumpOffset?: number) => void;
  showToast: (msg: string) => void;
}

export function useSymbolNavigation({
  activeFile,
  activeFileId,
  cursor,
  files,
  excludePatterns,
  navHistoryRef,
  setReferencesPeek,
  openFileById,
  showToast,
}: UseSymbolNavigationOptions) {
  const pushNavLocation = useCallback(() => {
    if (!activeFileId) return;
    navHistoryRef.current = [...navHistoryRef.current.slice(-39), { fileId: activeFileId, offset: cursor }];
  }, [activeFileId, cursor, navHistoryRef]);

  const handleJumpToSymbolLocation = useCallback(
    (loc: SymbolLocation) => {
      pushNavLocation();
      setReferencesPeek(null);
      openFileById(loc.fileId, loc.offset);
      showToast(`${loc.filePath}:${loc.line}`);
    },
    [pushNavLocation, setReferencesPeek, openFileById, showToast]
  );

  const handleGoToDefinition = useCallback(
    (explicitSymbol?: string) => {
      const sym =
        explicitSymbol ??
        (activeFile ? getIdentifierAtOffset(activeFile.content, cursor)?.name : undefined);
      if (!sym) {
        showToast('Place cursor on a symbol to jump to definition');
        return;
      }
      const defs = findSymbolDefinitions(sym, files, activeFileId, excludePatterns);
      if (defs.length === 0) {
        showToast(`No definition found for "${sym}"`);
        return;
      }
      if (defs.length === 1) {
        handleJumpToSymbolLocation(defs[0]);
      } else {
        setReferencesPeek({
          symbol: sym,
          title: `Definitions of ${sym} (${defs.length})`,
          items: defs,
        });
      }
    },
    [activeFile, cursor, files, activeFileId, excludePatterns, handleJumpToSymbolLocation, setReferencesPeek, showToast]
  );

  const handleFindReferences = useCallback(
    (explicitSymbol?: string) => {
      const sym =
        explicitSymbol ??
        (activeFile ? getIdentifierAtOffset(activeFile.content, cursor)?.name : undefined);
      if (!sym) {
        showToast('Place cursor on a symbol to find references');
        return;
      }
      const refs = findSymbolReferences(sym, files, excludePatterns);
      if (refs.length === 0) {
        showToast(`No references found for "${sym}"`);
        return;
      }
      setReferencesPeek({
        symbol: sym,
        title: `References to ${sym} (${refs.length})`,
        items: refs,
      });
    },
    [activeFile, cursor, files, excludePatterns, setReferencesPeek, showToast]
  );

  const handleNavigateBack = useCallback(() => {
    const stack = navHistoryRef.current;
    if (stack.length === 0) {
      showToast('Navigation history empty');
      return false;
    }
    const prev = stack.pop()!;
    openFileById(prev.fileId, prev.offset);
    return true;
  }, [navHistoryRef, openFileById, showToast]);

  return {
    pushNavLocation,
    handleJumpToSymbolLocation,
    handleGoToDefinition,
    handleFindReferences,
    handleNavigateBack,
  };
}
