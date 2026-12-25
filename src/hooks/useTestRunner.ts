import { useCallback, useMemo, useState } from 'react';
import { DatabaseConnection, FileWithPath, SidebarView } from '../types';
import {
  DiscoveredTest,
  discoverWorkspaceTests,
  executeDiscoveredTest,
  TestRunResult,
} from '../utils/testRunner';

interface UseTestRunnerOptions {
  visibleFiles: FileWithPath[];
  files: FileWithPath[];
  activeFile: FileWithPath | null;
  splitFile: FileWithPath | null;
  activeDatabase: DatabaseConnection | null;
  testResultsById: Record<string, TestRunResult>;
  setTestResultsById: React.Dispatch<React.SetStateAction<Record<string, TestRunResult>>>;
  createNodeByPath: (kind: 'file' | 'folder', parentId: string | null, rawName: string, initialContent?: string) => void;
  setSidebarView: (view: SidebarView) => void;
  showToast: (msg: string) => void;
}

export function useTestRunner({
  visibleFiles,
  files,
  activeFile,
  splitFile,
  activeDatabase,
  testResultsById,
  setTestResultsById,
  createNodeByPath,
  setSidebarView,
  showToast,
}: UseTestRunnerOptions) {
  const [isRunningTests, setIsRunningTests] = useState(false);

  const discoveredTests = useMemo(
    () => discoverWorkspaceTests(visibleFiles),
    [visibleFiles]
  );

  const testsFailedCount = useMemo(
    () =>
      discoveredTests.reduce(
        (count, t) => count + (testResultsById[t.id]?.status === 'fail' ? 1 : 0),
        0
      ),
    [discoveredTests, testResultsById]
  );

  const runSingleTest = useCallback(
    async (testId: string) => {
      const test = discoveredTests.find((t) => t.id === testId);
      if (!test) return;
      const file = files.find((f) => f.id === test.fileId);
      if (!file) return;
      setTestResultsById((prev) => ({
        ...prev,
        [testId]: { testId, status: 'running', durationMs: 0 },
      }));
      const res = await executeDiscoveredTest(test, file, files, activeDatabase);
      setTestResultsById((prev) => ({ ...prev, [testId]: res }));
      showToast(
        res.status === 'pass'
          ? `PASS ${test.name} (${res.durationMs}ms)`
          : `FAIL ${test.name}: ${(res.error || '').split('\n')[0].slice(0, 72)}`
      );
    },
    [discoveredTests, files, activeDatabase, showToast]
  );

  const runTestSubset = useCallback(
    async (subset: DiscoveredTest[]) => {
      if (subset.length === 0) return;
      setIsRunningTests(true);
      let passed = 0;
      let failed = 0;
      try {
        for (const test of subset) {
          const file = files.find((f) => f.id === test.fileId);
          if (!file) continue;
          setTestResultsById((prev) => ({
            ...prev,
            [test.id]: { testId: test.id, status: 'running', durationMs: 0 },
          }));
          const res = await executeDiscoveredTest(test, file, files, activeDatabase);
          setTestResultsById((prev) => ({ ...prev, [test.id]: res }));
          if (res.status === 'pass') passed++;
          else failed++;
        }
        showToast(`Tests finished: ${passed} passed, ${failed} failed`);
      } finally {
        setIsRunningTests(false);
      }
    },
    [files, activeDatabase, showToast]
  );

  const handleRunAllTests = useCallback(() => {
    void runTestSubset(discoveredTests);
  }, [runTestSubset, discoveredTests]);

  const handleRunFileTests = useCallback(
    (fileId: string) => {
      void runTestSubset(discoveredTests.filter((t) => t.fileId === fileId));
    },
    [runTestSubset, discoveredTests]
  );

  const handleCreateSampleTestFile = useCallback(() => {
    const sample = [
      '# Built-in pytest-compatible test suite — click any gutter play icon or Run All',
      '',
      'def add(a, b):',
      '    return a + b',
      '',
      'def test_addition_basic():',
      '    assert add(2, 3) == 5',
      '    assert add(-1, 1) == 0',
      '',
      'def test_list_comprehension():',
      '    squares = [x * x for x in range(5)]',
      '    assert squares == [0, 1, 4, 9, 16]',
      '',
      'def test_string_formatting():',
      '    name = "MF IDE"',
      '    assert f"Hello, {name}!" == "Hello, MF IDE!"',
      '',
    ].join('\n');
    createNodeByPath('file', null, 'tests/test_core.py', sample);
    setSidebarView('tests');
    showToast('Created tests/test_core.py');
  }, [createNodeByPath, setSidebarView, showToast]);

  const activeFileGutterTests = useMemo(() => {
    if (!activeFile) return [];
    return discoveredTests
      .filter((t) => t.fileId === activeFile.id)
      .map((t) => ({
        id: t.id,
        name: t.name,
        line: t.line,
        status: testResultsById[t.id]?.status ?? ('idle' as const),
      }));
  }, [activeFile, discoveredTests, testResultsById]);

  const splitFileGutterTests = useMemo(() => {
    if (!splitFile) return [];
    return discoveredTests
      .filter((t) => t.fileId === splitFile.id)
      .map((t) => ({
        id: t.id,
        name: t.name,
        line: t.line,
        status: testResultsById[t.id]?.status ?? ('idle' as const),
      }));
  }, [splitFile, discoveredTests, testResultsById]);

  return {
    testResultsById,
    isRunningTests,
    discoveredTests,
    testsFailedCount,
    runSingleTest,
    handleRunAllTests,
    handleRunFileTests,
    handleCreateSampleTestFile,
    activeFileGutterTests,
    splitFileGutterTests,
  };
}
