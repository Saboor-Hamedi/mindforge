import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Columns2,
  Eye,
  Maximize2,
  Minimize2,
  PanelLeft,
  Plus,
  Settings as SettingsIcon,
  Sparkles,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import {
  AiMessage,
  AppMode,
  AppSettings,
  CaretKind,
  DailyActivity,
  EditorFont,
  LunaStyle,
  Note,
  OpenTab,
  RightPaneTab,
  ScanResult,
} from './types';
import { getThemePalette, hexWithAlpha, parseThemeKind } from './data/themes';
import { SEED_NOTES } from './data/seedNotes';
import { parseSoundProfile } from './utils/soundEngine';
import { countWords, getRowCol, resolveWikilink } from './utils/wikilinks';
import { createInitialVimState, VimState } from './utils/vimEngine';
import {
  loadActiveNoteId,
  loadActivity,
  loadAiMessages,
  loadCmdHistory,
  loadNotes,
  loadScans,
  loadSettings,
  loadTabs,
  saveActiveNoteId,
  saveActivity,
  saveAiMessages,
  saveCmdHistory,
  saveNotes,
  saveScans,
  saveSettings,
  saveTabs,
  todayKey,
} from './utils/storage';
import { Sidebar } from './components/Sidebar';
import { EditorPane } from './components/EditorPane';
import { RightPane } from './components/RightPane';
import { LunaLine } from './components/LunaLine';
import { WelcomeDashboard } from './components/WelcomeDashboard';
import { DocsView, HelpView, StatsView, WebScanView } from './components/SecondaryViews';
import { TerminalDrawer } from './components/TerminalDrawer';
import { CommandDock } from './components/CommandDock';
import { DeleteConfirmModal, QuickPaletteModal, RenameModal, SettingsModal } from './components/Modals';

export default function App() {
  const [notes, setNotes] = useState<Note[]>(() => loadNotes());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [tabs, setTabs] = useState<OpenTab[]>(() => loadTabs(loadNotes()));
  const [activeNoteId, setActiveNoteId] = useState<number | null>(() => loadActiveNoteId(loadTabs(loadNotes())));
  const [activity, setActivity] = useState<DailyActivity[]>(() => loadActivity());
  const [scans, setScans] = useState<ScanResult[]>(() => loadScans());
  const [activeScan, setActiveScan] = useState<ScanResult | null>(() => loadScans()[0] ?? null);
  const [cmdHistory, setCmdHistory] = useState<string[]>(() => loadCmdHistory());
  const [aiMessages, setAiMessages] = useState<AiMessage[]>(() => loadAiMessages());

  const [appMode, setAppMode] = useState<AppMode>('normal');
  const [rightPaneOpen, setRightPaneOpen] = useState(true);
  const [rightPaneTab, setRightPaneTab] = useState<RightPaneTab>('ai');
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [commandDockOpen, setCommandDockOpen] = useState(false);
  const [paletteModal, setPaletteModal] = useState<{ open: boolean; mode: 'notes' | 'commands' }>({
    open: false,
    mode: 'notes',
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<Note | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Note | null>(null);
  const [draggingFiles, setDraggingFiles] = useState(false);

  const [cursor, setCursor] = useState(0);
  const [scrollPct, setScrollPct] = useState(0);
  const [vim, setVim] = useState<VimState>(() => createInitialVimState());
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [editorFocusSignal, setEditorFocusSignal] = useState(0);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setStatusToast(null), 2800);
  }, []);

  // Persist workspace state to localStorage
  useEffect(() => saveNotes(notes), [notes]);
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => saveTabs(tabs), [tabs]);
  useEffect(() => saveActiveNoteId(activeNoteId), [activeNoteId]);
  useEffect(() => saveActivity(activity), [activity]);
  useEffect(() => saveScans(scans), [scans]);
  useEffect(() => saveCmdHistory(cmdHistory), [cmdHistory]);
  useEffect(() => saveAiMessages(aiMessages), [aiMessages]);

  // Track active seconds every 30s
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const key = todayKey();
      setActivity((prev) => {
        const exists = prev.some((d) => d.date === key);
        if (!exists) {
          return [...prev, { date: key, activeSeconds: 30, keystrokes: 0, wordsWritten: 0, notesCreated: 0, notesEdited: 0 }];
        }
        return prev.map((d) => (d.date === key ? { ...d, activeSeconds: d.activeSeconds + 30 } : d));
      });
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const palette = useMemo(
    () => getThemePalette(settings.themeKind, settings.accentOverrides),
    [settings.themeKind, settings.accentOverrides]
  );

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeNoteId) ?? null,
    [notes, activeNoteId]
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const bumpActivity = useCallback((delta: Partial<DailyActivity>) => {
    const key = todayKey();
    setActivity((prev) => {
      const idx = prev.findIndex((d) => d.date === key);
      if (idx === -1) {
        return [
          ...prev,
          {
            date: key,
            activeSeconds: delta.activeSeconds ?? 0,
            keystrokes: delta.keystrokes ?? 0,
            wordsWritten: delta.wordsWritten ?? 0,
            notesCreated: delta.notesCreated ?? 0,
            notesEdited: delta.notesEdited ?? 0,
          },
        ];
      }
      const next = [...prev];
      const cur = next[idx];
      next[idx] = {
        ...cur,
        activeSeconds: cur.activeSeconds + (delta.activeSeconds ?? 0),
        keystrokes: cur.keystrokes + (delta.keystrokes ?? 0),
        wordsWritten: Math.max(0, cur.wordsWritten + (delta.wordsWritten ?? 0)),
        notesCreated: cur.notesCreated + (delta.notesCreated ?? 0),
        notesEdited: cur.notesEdited + (delta.notesEdited ?? 0),
      };
      return next;
    });
  }, []);

  const openNoteById = useCallback(
    (id: number) => {
      const found = notes.find((n) => n.id === id);
      if (!found) return;
      setTabs((prev) =>
        prev.some((t) => t.noteId === id) ? prev : [...prev, { noteId: id, title: found.topic, isDirty: false }]
      );
      setActiveNoteId(id);
      setAppMode('normal');
      setCursor(0);
      setScrollPct(0);
      setVim((v) => ({ ...createInitialVimState(), register: v.register, registerLinewise: v.registerLinewise }));
      setEditorFocusSignal((s) => s + 1);
    },
    [notes]
  );

  const createNote = useCallback(
    (title?: string, initialBody?: string) => {
      const nextId = notes.reduce((max, n) => Math.max(max, n.id), 0) + 1;
      const topic = title?.trim() || `Untitled Note ${nextId}`;
      const now = new Date().toISOString();
      const newNote: Note = {
        id: nextId,
        topic,
        body: initialBody ?? `# ${topic}\n\n`,
        createdAt: now,
        updatedAt: now,
      };
      setNotes((prev) => [newNote, ...prev]);
      setTabs((prev) => [...prev, { noteId: nextId, title: topic, isDirty: false }]);
      setActiveNoteId(nextId);
      setAppMode('normal');
      setCursor(newNote.body.length);
      setVim((v) => ({ ...createInitialVimState(), subMode: 'insert', register: v.register }));
      bumpActivity({ notesCreated: 1 });
      showToast(`Created "${topic}"`);
      setEditorFocusSignal((s) => s + 1);
      return newNote;
    },
    [notes, bumpActivity, showToast]
  );

  const openWikilink = useCallback(
    (target: string) => {
      const existing = resolveWikilink(target, notes);
      if (existing) {
        openNoteById(existing.id);
      } else {
        createNote(target);
      }
    },
    [notes, openNoteById, createNote]
  );

  const closeTab = useCallback(
    (noteId: number) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.noteId === noteId);
        const next = prev.filter((t) => t.noteId !== noteId);
        if (activeNoteId === noteId) {
          const fallback = next[Math.max(0, idx - 1)]?.noteId ?? null;
          setActiveNoteId(fallback);
        }
        return next;
      });
    },
    [activeNoteId]
  );

  const handleRenameNote = useCallback(
    (id: number, newTitle: string) => {
      setNotes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, topic: newTitle, updatedAt: new Date().toISOString() } : n))
      );
      setTabs((prev) => prev.map((t) => (t.noteId === id ? { ...t, title: newTitle } : t)));
      showToast(`Renamed to "${newTitle}"`);
    },
    [showToast]
  );

  const handleDeleteNote = useCallback(
    (id: number) => {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      closeTab(id);
      showToast('Note deleted');
    },
    [closeTab, showToast]
  );

  const handleChangeBody = useCallback(
    (nextBody: string, nextCursor?: number) => {
      if (activeNoteId === null) return;
      const prevWords = activeNote ? countWords(activeNote.body) : 0;
      const nextWords = countWords(nextBody);
      setNotes((prev) =>
        prev.map((n) =>
          n.id === activeNoteId ? { ...n, body: nextBody, updatedAt: new Date().toISOString() } : n
        )
      );
      setTabs((prev) => prev.map((t) => (t.noteId === activeNoteId ? { ...t, isDirty: false } : t)));
      if (nextCursor !== undefined) setCursor(nextCursor);
      if (nextWords > prevWords) {
        bumpActivity({ wordsWritten: nextWords - prevWords });
      }
    },
    [activeNoteId, activeNote, bumpActivity]
  );

  const toggleCheckboxAtLine = useCallback(
    (lineIndex: number) => {
      if (!activeNote) return;
      const lines = activeNote.body.split('\n');
      const line = lines[lineIndex];
      if (line === undefined) return;
      if (/^(\s*[-*+]\s+)\[ \]/.test(line)) {
        lines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[ \]/, '$1[x]');
      } else if (/^(\s*[-*+]\s+)\[[xX]\]/.test(line)) {
        lines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[[xX]\]/, '$1[ ]');
      } else {
        return;
      }
      handleChangeBody(lines.join('\n'));
    },
    [activeNote, handleChangeBody]
  );

  const runWebScan = useCallback(
    async (url: string, opts: { full: boolean; probeForms: boolean; note: string }) => {
      setAppMode('scan_report');
      setScanning(true);
      setScanError(null);
      try {
        const res = await fetch('/api/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(opts ? { url, ...opts } : { url }),
        });
        const data = (await res.json()) as ScanResult & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'WebScan failed');
        }
        setActiveScan(data);
        setScans((prev) => [data, ...prev.slice(0, 49)]);
        showToast(`Scan complete: ${data.findings.length} finding(s)`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Scan failed';
        setScanError(msg);
        showToast(msg);
      } finally {
        setScanning(false);
      }
    },
    [showToast]
  );

  const exportActiveNoteMd = useCallback(() => {
    if (!activeNote) {
      showToast('No active note to export');
      return;
    }
    const blob = new Blob([activeNote.body], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeNote.topic.replace(/[^a-z0-9-_]+/gi, '_')}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${activeNote.topic}.md`);
  }, [activeNote, showToast]);

  const exportVaultJson = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: '0.1.14',
      notes,
      scans,
      settings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mindforge-backup-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded vault backup JSON');
  }, [notes, scans, settings, showToast]);

  const importFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => /\.(md|markdown|txt)$/i.test(f.name));
      if (list.length === 0) {
        showToast('Drop .md or .txt files to import');
        return;
      }
      let nextId = notes.reduce((max, n) => Math.max(max, n.id), 0) + 1;
      const imported: Note[] = [];
      for (const file of list) {
        const text = await file.text();
        const topic = file.name.replace(/\.(md|markdown|txt)$/i, '');
        const now = new Date().toISOString();
        imported.push({ id: nextId++, topic, body: text, createdAt: now, updatedAt: now });
      }
      setNotes((prev) => [...imported, ...prev]);
      const first = imported[0];
      if (first) {
        setTabs((prev) => [...prev, { noteId: first.id, title: first.topic, isDirty: false }]);
        setActiveNoteId(first.id);
        setAppMode('normal');
      }
      showToast(`Imported ${imported.length} note${imported.length === 1 ? '' : 's'}`);
    },
    [notes, showToast]
  );

  // Colon command dispatcher
  const executeCommand = useCallback(
    (rawInput: string) => {
      const clean = rawInput.replace(/^:/, '').trim();
      if (!clean) return;
      setCmdHistory((prev) => [clean, ...prev.filter((h) => h !== clean)].slice(0, 200));

      const parts = clean.split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const arg = parts.slice(1).join(' ').trim();

      switch (cmd) {
        case 'w':
        case 'write':
          saveNotes(notes);
          showToast('Saved to local vault');
          break;
        case 'q':
        case 'quit':
          if (appMode !== 'normal') setAppMode('normal');
          else if (activeNoteId !== null) closeTab(activeNoteId);
          break;
        case 'wq':
        case 'x':
          saveNotes(notes);
          if (activeNoteId !== null) closeTab(activeNoteId);
          showToast('Saved & closed tab');
          break;
        case 'new':
          createNote(arg || undefined);
          break;
        case 'r':
        case 'rename':
          if (!activeNote) break;
          if (arg) handleRenameNote(activeNote.id, arg);
          else setRenameTarget(activeNote);
          break;
        case 'd':
        case 'delete':
          if (activeNote) setDeleteTarget(activeNote);
          break;
        case 'clear':
          if (activeNote) {
            handleChangeBody('', 0);
            showToast('Cleared active note');
          }
          break;
        case 'export':
          exportActiveNoteMd();
          break;
        case 'backup':
          exportVaultJson();
          break;
        case 'theme': {
          const parsed = parseThemeKind(arg);
          if (parsed) {
            updateSettings({ themeKind: parsed, accentOverrides: { accent: null, text: null } });
            showToast(`Theme: ${parsed}`);
          } else {
            showToast('Unknown theme. Try: ayu, tokyonight, dracula, catppuccin, nord, gruvbox');
          }
          break;
        }
        case 'font': {
          const low = arg.toLowerCase();
          const font: EditorFont | null = low.includes('fira')
            ? 'Fira Code'
            : low.includes('victor')
            ? 'Victor Mono'
            : low.includes('jet')
            ? 'JetBrains Mono'
            : null;
          if (font) {
            updateSettings({ fontFamily: font });
            showToast(`Font: ${font}`);
          } else {
            showToast('Fonts: jetbrains, fira, victor');
          }
          break;
        }
        case 'caret': {
          const validCarets: CaretKind[] = [
            'block', 'beam', 'underline', 'candle', 'fire', 'water', 'snow',
            'neon', 'rainbow', 'electric', 'comet', 'matrix', 'ice', 'glitch', 'heartbeat',
          ];
          const c = arg.toLowerCase() as CaretKind;
          if (validCarets.includes(c)) {
            updateSettings({ caretKind: c });
            showToast(`Caret: ${c}`);
          } else {
            showToast('Carets: fire, water, neon, electric, matrix, ice, glitch, comet, block...');
          }
          break;
        }
        case 'luna': {
          const styles: LunaStyle[] = ['pill', 'powerline', 'floating', 'minimal'];
          const st = arg.toLowerCase() as LunaStyle;
          if (styles.includes(st)) {
            updateSettings({ lunaline: { ...settings.lunaline, style: st } });
            showToast(`LunaLine: ${st}`);
          } else {
            showToast('LunaLine styles: pill, powerline, floating, minimal');
          }
          break;
        }
        case 'sound': {
          const sp = parseSoundProfile(arg);
          if (sp) {
            updateSettings({ soundProfile: sp });
            showToast(`Sound: ${sp}`);
          } else {
            showToast('Sounds: off, thocky, clacky, creamy, marbly, poppy, clicky');
          }
          break;
        }
        case 'settings':
          setSettingsOpen(true);
          break;
        case 'preview':
          setRightPaneTab('preview');
          setRightPaneOpen(true);
          break;
        case 'nopreview':
          setRightPaneOpen(false);
          break;
        case 'ai':
          if (rightPaneOpen && rightPaneTab === 'ai') {
            setRightPaneOpen(false);
          } else {
            setRightPaneTab('ai');
            setRightPaneOpen(true);
          }
          break;
        case 'outline':
        case 'ol':
          setRightPaneTab('outline');
          setRightPaneOpen(true);
          break;
        case 'backlinks':
        case 'bl':
          setRightPaneTab('backlinks');
          setRightPaneOpen(true);
          break;
        case 'sidebar':
          updateSettings({ sidebarOpen: !settings.sidebarOpen });
          break;
        case 'term':
          setTerminalOpen((v) => !v);
          break;
        case 'doc':
        case 'docs':
          setAppMode('doc');
          break;
        case 'help':
          setAppMode('help');
          break;
        case 'stats':
          setAppMode('stats');
          break;
        case 'zen':
          updateSettings({ zenMode: !settings.zenMode });
          break;
        case 'tabs':
          updateSettings({ showTabs: !settings.showTabs });
          break;
        case 'titlebar':
          updateSettings({ showTitlebar: !settings.showTitlebar });
          break;
        case 'live':
          updateSettings({ inlineMode: true });
          showToast('Live Inline Markdown enabled');
          break;
        case 'raw':
          updateSettings({ inlineMode: false });
          showToast('Raw Monospace mode enabled');
          break;
        case 'noh':
          setVim((v) => ({ ...v, searchQuery: '' }));
          showToast('Cleared search');
          break;
        case 'vim':
          if (arg === 'off') updateSettings({ editorInputMode: 'hybrid' });
          else updateSettings({ editorInputMode: 'vim' });
          showToast(`Mode: ${arg === 'off' ? 'Hybrid' : 'Vim'}`);
          break;
        case 'mode':
          if (arg === 'hybrid' || arg === 'vim') {
            updateSettings({ editorInputMode: arg });
            showToast(`Editor mode: ${arg}`);
          }
          break;
        case 'set':
          if (arg === 'nu' || arg === 'number') updateSettings({ showLineNumbers: true });
          else if (arg === 'nonu' || arg === 'nonumber') updateSettings({ showLineNumbers: false });
          else if (arg === 'showcmd') updateSettings({ showCmdHud: true });
          else if (arg === 'noshowcmd') updateSettings({ showCmdHud: false });
          else showToast(`Unknown option: ${arg}`);
          break;
        case 'scans':
          setAppMode('scan_history');
          break;
        case 'scan': {
          const tokens = arg.split(/\s+/).filter(Boolean);
          const url = tokens.find((t) => !t.startsWith('--'));
          if (!url) {
            setAppMode('scan_report');
          } else {
            const full = tokens.includes('--full');
            const probeForms = tokens.includes('--probe-forms');
            void runWebScan(url, { full, probeForms, note: '' });
          }
          break;
        }
        default:
          showToast(`Unknown command: :${cmd}`);
      }
    },
    [
      notes,
      appMode,
      activeNoteId,
      activeNote,
      settings,
      rightPaneOpen,
      rightPaneTab,
      closeTab,
      createNote,
      handleRenameNote,
      handleChangeBody,
      exportActiveNoteMd,
      exportVaultJson,
      updateSettings,
      runWebScan,
      showToast,
    ]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && e.shiftKey && key === 'p') {
        e.preventDefault();
        setPaletteModal({ open: true, mode: 'commands' });
        return;
      }
      if (mod && !e.shiftKey && key === 'p') {
        e.preventDefault();
        setPaletteModal({ open: true, mode: 'notes' });
        return;
      }
      if (mod && key === ',') {
        e.preventDefault();
        setSettingsOpen((v) => !v);
        return;
      }
      if (mod && key === 's') {
        e.preventDefault();
        saveNotes(notes);
        showToast('Saved to local vault');
        return;
      }
      if (mod && !e.shiftKey && key === 'n') {
        e.preventDefault();
        createNote();
        return;
      }
      if (mod && key === 'b') {
        e.preventDefault();
        updateSettings({ sidebarOpen: !settings.sidebarOpen });
        return;
      }
      if (mod && key === 'e') {
        e.preventDefault();
        updateSettings({ inlineMode: !settings.inlineMode });
        showToast(settings.inlineMode ? 'Raw Monospace mode' : 'Live Inline Markdown');
        return;
      }
      if (mod && e.key === '\\') {
        e.preventDefault();
        if (rightPaneOpen && rightPaneTab === 'preview') setRightPaneOpen(false);
        else {
          setRightPaneTab('preview');
          setRightPaneOpen(true);
        }
        return;
      }
      if (mod && e.shiftKey && key === 'i') {
        e.preventDefault();
        if (rightPaneOpen && rightPaneTab === 'ai') setRightPaneOpen(false);
        else {
          setRightPaneTab('ai');
          setRightPaneOpen(true);
        }
        return;
      }
      if (mod && key === 'j') {
        e.preventDefault();
        setTerminalOpen((v) => !v);
        return;
      }
      if (mod && e.key === '.') {
        e.preventDefault();
        updateSettings({ zenMode: !settings.zenMode });
        return;
      }
      if (mod && key === 'w') {
        if (activeNoteId !== null) {
          e.preventDefault();
          closeTab(activeNoteId);
        }
        return;
      }
      if (mod && e.shiftKey && key === 'd' && activeNote) {
        e.preventDefault();
        setDeleteTarget(activeNote);
        return;
      }
      if (mod && !e.shiftKey && key >= '1' && key <= '9') {
        const tab = tabs[Number(key) - 1];
        if (tab) {
          e.preventDefault();
          openNoteById(tab.noteId);
        }
        return;
      }
      if (e.key === 'F1') {
        e.preventDefault();
        setAppMode((m) => (m === 'help' ? 'normal' : 'help'));
        return;
      }
      if (e.key === 'F2' && activeNote) {
        e.preventDefault();
        setRenameTarget(activeNote);
        return;
      }
      // Open Command Dock with `:` when not typing inside an input/textarea
      if (e.key === ':' && !mod && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA')) {
          e.preventDefault();
          setCommandDockOpen(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    notes,
    settings,
    rightPaneOpen,
    rightPaneTab,
    activeNoteId,
    activeNote,
    tabs,
    createNote,
    updateSettings,
    closeTab,
    openNoteById,
    showToast,
  ]);

  const { row, col } = useMemo(
    () => (activeNote ? getRowCol(activeNote.body, cursor) : { row: 1, col: 1 }),
    [activeNote, cursor]
  );

  const wordCount = useMemo(() => (activeNote ? countWords(activeNote.body) : 0), [activeNote]);
  const charCount = activeNote ? activeNote.body.length : 0;

  return (
    <div
      className="relative flex h-screen w-screen flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: `"${settings.fontFamily}", monospace`,
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingFiles(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingFiles(false);
        if (e.dataTransfer.files?.length) {
          void importFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Top Custom Titlebar */}
      {settings.showTitlebar && !settings.zenMode && (
        <header
          className="flex h-9 shrink-0 items-center justify-between px-3 text-xs select-none"
          style={{
            backgroundColor: palette.sidebarBg,
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => updateSettings({ sidebarOpen: !settings.sidebarOpen })}
              title="Toggle Sidebar (Ctrl+B)"
              className="cursor-pointer rounded p-1 transition-opacity hover:opacity-100"
              style={{ color: settings.sidebarOpen ? palette.accent : palette.muted }}
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <span className="font-bold tracking-widest" style={{ color: palette.accent }}>
              MINDFORGE
            </span>
            <span style={{ color: hexWithAlpha(palette.border, 1) }}>|</span>
            <span className="truncate text-[11px]" style={{ color: palette.text }}>
              {appMode === 'normal'
                ? activeNote?.topic || 'Welcome'
                : appMode === 'stats'
                ? 'Workspace Statistics'
                : appMode === 'doc'
                ? 'Documentation'
                : appMode === 'help'
                ? 'Shortcuts & Help'
                : 'WebScan Security Audit'}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => updateSettings({ inlineMode: !settings.inlineMode })}
              title="Toggle Live Inline / Raw Mode (Ctrl+E)"
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px]"
              style={{
                backgroundColor: settings.inlineMode ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                color: settings.inlineMode ? palette.accent : palette.muted,
              }}
            >
              <Eye className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{settings.inlineMode ? 'Inline' : 'Raw'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (rightPaneOpen && rightPaneTab === 'preview') setRightPaneOpen(false);
                else {
                  setRightPaneTab('preview');
                  setRightPaneOpen(true);
                }
              }}
              title="Toggle Split Preview (Ctrl+\)"
              className="cursor-pointer rounded p-1.5"
              style={{ color: rightPaneOpen && rightPaneTab === 'preview' ? palette.accent : palette.muted }}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (rightPaneOpen && rightPaneTab === 'ai') setRightPaneOpen(false);
                else {
                  setRightPaneTab('ai');
                  setRightPaneOpen(true);
                }
              }}
              title="Toggle AI Agent (Ctrl+Shift+I)"
              className="cursor-pointer rounded p-1.5"
              style={{ color: rightPaneOpen && rightPaneTab === 'ai' ? palette.accent : palette.muted }}
            >
              <Sparkles className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTerminalOpen((v) => !v)}
              title="Toggle Terminal (Ctrl+J)"
              className="cursor-pointer rounded p-1.5"
              style={{ color: terminalOpen ? palette.accent : palette.muted }}
            >
              <TerminalIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Settings (Ctrl+,)"
              className="cursor-pointer rounded p-1.5"
              style={{ color: palette.muted }}
            >
              <SettingsIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ zenMode: !settings.zenMode })}
              title="Zen Focus Mode (Ctrl+.)"
              className="cursor-pointer rounded p-1.5"
              style={{ color: palette.muted }}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>
      )}

      {/* Zen Exit Floating Pill */}
      {settings.zenMode && (
        <button
          type="button"
          onClick={() => updateSettings({ zenMode: false })}
          className="fixed top-3 right-4 z-40 flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] opacity-60 transition-opacity hover:opacity-100"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${palette.border}`,
            color: palette.text,
          }}
        >
          <Minimize2 className="h-3 w-3" />
          Exit Zen (Ctrl+.)
        </button>
      )}

      {/* Main 3-Column Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          open={settings.sidebarOpen && !settings.zenMode}
          width={settings.sidebarWidth}
          notes={notes}
          activeNoteId={activeNoteId}
          appMode={appMode}
          palette={palette}
          fontFamily={settings.fontFamily}
          onSelectNote={openNoteById}
          onCreateNote={() => createNote()}
          onRenameNote={setRenameTarget}
          onDeleteNote={setDeleteTarget}
          onSetAppMode={setAppMode}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        {/* Center Column */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Document Tabs Strip */}
          {settings.showTabs && !settings.zenMode && appMode === 'normal' && tabs.length > 0 && (
            <div
              className="flex h-9 shrink-0 items-center gap-0.5 overflow-x-auto px-2 select-none"
              style={{
                backgroundColor: palette.bg,
                borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
              }}
            >
              {tabs.map((tab) => {
                const active = tab.noteId === activeNoteId;
                return (
                  <div
                    key={tab.noteId}
                    onClick={() => openNoteById(tab.noteId)}
                    className="group flex h-full max-w-[200px] shrink-0 cursor-pointer items-center gap-2 px-3 text-xs transition-colors"
                    style={{
                      color: active ? palette.text : palette.muted,
                      borderBottom: active ? `2px solid ${palette.accent}` : '2px solid transparent',
                      backgroundColor: active ? hexWithAlpha(palette.surface, 0.5) : 'transparent',
                    }}
                  >
                    <span className="truncate">{tab.title}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.noteId);
                      }}
                      className="cursor-pointer rounded p-0.5 opacity-0 transition-opacity hover:opacity-100 group-hover:opacity-75"
                      style={{ color: palette.muted }}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => createNote()}
                title="New Note (Ctrl+N)"
                className="ml-1 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded opacity-70 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Active Center View */}
          {appMode === 'stats' ? (
            <StatsView
              notes={notes}
              activity={activity}
              palette={palette}
              fontFamily={settings.fontFamily}
              onOpenNote={openNoteById}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'doc' ? (
            <DocsView
              notes={notes}
              palette={palette}
              fontFamily={settings.fontFamily}
              onOpenWikilink={openWikilink}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'help' ? (
            <HelpView
              palette={palette}
              fontFamily={settings.fontFamily}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'scan_report' || appMode === 'scan_history' ? (
            <WebScanView
              mode={appMode}
              scans={scans}
              activeScan={activeScan}
              scanning={scanning}
              scanError={scanError}
              palette={palette}
              fontFamily={settings.fontFamily}
              onRunScan={(url, opts) => void runWebScan(url, opts)}
              onSelectScan={setActiveScan}
              onDeleteScan={(id) => {
                setScans((prev) => prev.filter((s) => s.id !== id));
                if (activeScan?.id === id) setActiveScan(null);
              }}
              onSwitchMode={setAppMode}
              onClose={() => setAppMode('normal')}
            />
          ) : activeNote ? (
            <EditorPane
              note={activeNote}
              notes={notes}
              settings={settings}
              palette={palette}
              cursor={cursor}
              vim={vim}
              onChangeBody={handleChangeBody}
              onCursorChange={(c, pct) => {
                setCursor(c);
                setScrollPct(pct);
              }}
              onVimChange={setVim}
              onOpenWikilink={openWikilink}
              onOpenCommandDock={() => setCommandDockOpen(true)}
              onStatusToast={showToast}
              onRecordKeystroke={() => bumpActivity({ keystrokes: 1 })}
              editorFocusSignal={editorFocusSignal}
            />
          ) : (
            <WelcomeDashboard
              notes={notes}
              palette={palette}
              fontFamily={settings.fontFamily}
              onNewNote={() => createNote()}
              onFindNote={() => setPaletteModal({ open: true, mode: 'notes' })}
              onToggleTerminal={() => setTerminalOpen((v) => !v)}
              onToggleAi={() => {
                setRightPaneTab('ai');
                setRightPaneOpen(true);
              }}
              onOpenDocs={() => setAppMode('doc')}
              onOpenSettings={() => setSettingsOpen(true)}
              onToggleZen={() => updateSettings({ zenMode: !settings.zenMode })}
              onOpenNote={openNoteById}
            />
          )}

          {/* Bottom Embedded Terminal Drawer */}
          <TerminalDrawer
            open={terminalOpen && !settings.zenMode}
            notes={notes}
            activeNote={activeNote}
            palette={palette}
            fontFamily={settings.fontFamily}
            onClose={() => setTerminalOpen(false)}
            onExecuteColonCommand={executeCommand}
          />
        </main>

        {/* Right Pane (Preview, AI Agent, Backlinks, Outline) */}
        {!settings.zenMode && (
          <RightPane
            open={rightPaneOpen}
            activeTab={rightPaneTab}
            onSelectTab={setRightPaneTab}
            onClose={() => setRightPaneOpen(false)}
            activeNote={activeNote}
            notes={notes}
            palette={palette}
            fontFamily={settings.fontFamily}
            fontSize={settings.fontSize}
            aiMessages={aiMessages}
            onAiMessagesChange={setAiMessages}
            onOpenWikilink={openWikilink}
            onOpenNoteById={openNoteById}
            onJumpToOffset={(offset) => {
              setAppMode('normal');
              setCursor(offset);
              setEditorFocusSignal((s) => s + 1);
            }}
            onToggleCheckbox={toggleCheckboxAtLine}
          />
        )}
      </div>

      {/* Bottom LunaLine Status Bar */}
      {!settings.zenMode && (
        <LunaLine
          settings={settings}
          palette={palette}
          vimSubMode={vim.subMode}
          activeTitle={activeNote?.topic ?? 'Untitled Note'}
          wordCount={wordCount}
          charCount={charCount}
          row={row}
          col={col}
          scrollPct={scrollPct}
          rightPaneAiOpen={rightPaneOpen && rightPaneTab === 'ai'}
          statusToast={statusToast}
          onClickMode={() => {
            const next = settings.editorInputMode === 'vim' ? 'hybrid' : 'vim';
            updateSettings({ editorInputMode: next });
            showToast(`Switched to ${next.toUpperCase()} mode`);
          }}
          onOpenCommandDock={() => setCommandDockOpen(true)}
          onToggleAi={() => {
            if (rightPaneOpen && rightPaneTab === 'ai') setRightPaneOpen(false);
            else {
              setRightPaneTab('ai');
              setRightPaneOpen(true);
            }
          }}
          onToggleTerminal={() => setTerminalOpen((v) => !v)}
        />
      )}

      {/* Floating Colon Command Dock */}
      <CommandDock
        open={commandDockOpen}
        history={cmdHistory}
        palette={palette}
        fontFamily={settings.fontFamily}
        onExecute={executeCommand}
        onClose={() => setCommandDockOpen(false)}
      />

      {/* Modals */}
      <QuickPaletteModal
        open={paletteModal.open}
        initialMode={paletteModal.mode}
        notes={notes}
        palette={palette}
        fontFamily={settings.fontFamily}
        onSelectNote={openNoteById}
        onCreateNoteWithTitle={(title) => createNote(title)}
        onRunCommand={executeCommand}
        onClose={() => setPaletteModal((p) => ({ ...p, open: false }))}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        palette={palette}
        onUpdateSettings={updateSettings}
        onExportVault={exportVaultJson}
        onImportFiles={(files) => void importFiles(files)}
        onResetVault={() => {
          setNotes(SEED_NOTES);
          const first = SEED_NOTES[0];
          setTabs(first ? [{ noteId: first.id, title: first.topic, isDirty: false }] : []);
          setActiveNoteId(first?.id ?? null);
          showToast('Restored starter vault');
        }}
        onClose={() => setSettingsOpen(false)}
      />

      <RenameModal
        note={renameTarget}
        palette={palette}
        fontFamily={settings.fontFamily}
        onConfirm={handleRenameNote}
        onClose={() => setRenameTarget(null)}
      />

      <DeleteConfirmModal
        note={deleteTarget}
        palette={palette}
        fontFamily={settings.fontFamily}
        onConfirm={handleDeleteNote}
        onClose={() => setDeleteTarget(null)}
      />

      {/* Drag & Drop Import Overlay */}
      {draggingFiles && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center backdrop-blur-xs"
          style={{ backgroundColor: hexWithAlpha(palette.bg, 0.85) }}
        >
          <div
            className="rounded-xl border-2 border-dashed px-10 py-8 text-center"
            style={{ borderColor: palette.accent, color: palette.text }}
          >
            <div className="text-sm font-bold" style={{ color: palette.accent }}>
              Drop Markdown Files to Import
            </div>
            <div className="mt-1 text-xs" style={{ color: palette.muted }}>
              Supports .md, .markdown, and .txt files
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
