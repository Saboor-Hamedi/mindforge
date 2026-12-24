import {
  AiMessage,
  AppSettings,
  DailyActivity,
  Note,
  OpenTab,
  ScanResult,
} from '../types';
import { SEED_NOTES } from '../data/seedNotes';

const KEYS = {
  notes: 'mindforge_notes_v1',
  settings: 'mindforge_settings_v1',
  tabs: 'mindforge_tabs_v1',
  activeNoteId: 'mindforge_active_note_v1',
  activity: 'mindforge_activity_v1',
  scans: 'mindforge_scans_v1',
  cmdHistory: 'mindforge_cmd_history_v1',
  aiMessages: 'mindforge_ai_messages_v1',
};

export const DEFAULT_SETTINGS: AppSettings = {
  themeKind: 'ayu',
  accentOverrides: {
    accent: '#F43F5E',
    text: '#5EEAD4',
  },
  opacity: 1,
  blurEffect: 'none',
  fontFamily: 'JetBrains Mono',
  fontSize: 15,
  editorInputMode: 'vim',
  inlineMode: true,
  showLineNumbers: true,
  showCmdHud: true,
  showTitlebar: true,
  showTabs: true,
  sidebarOpen: true,
  sidebarWidth: 256,
  zenMode: false,
  caretKind: 'neon',
  caretAnimations: true,
  caretBlink: true,
  soundProfile: 'off',
  lunaline: {
    enabled: true,
    style: 'pill',
    colorMode: 'dynamic',
    showMode: true,
    showFileInfo: true,
    showWordCount: true,
    showCharCount: true,
    showReadingTime: true,
    showCursorPos: true,
    showProgress: true,
    showEncoding: true,
    showAiButton: true,
  },
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadNotes(): Note[] {
  const stored = safeRead<Note[] | null>(KEYS.notes, null);
  if (Array.isArray(stored) && stored.length > 0) {
    return stored;
  }
  return SEED_NOTES;
}

export function saveNotes(notes: Note[]): void {
  safeWrite(KEYS.notes, notes);
}

export function loadSettings(): AppSettings {
  const stored = safeRead<Partial<AppSettings> | null>(KEYS.settings, null);
  if (!stored) return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    accentOverrides: {
      ...DEFAULT_SETTINGS.accentOverrides,
      ...(stored.accentOverrides ?? {}),
    },
    lunaline: {
      ...DEFAULT_SETTINGS.lunaline,
      ...(stored.lunaline ?? {}),
    },
  };
}

export function saveSettings(settings: AppSettings): void {
  safeWrite(KEYS.settings, settings);
}

export function loadTabs(notes: Note[]): OpenTab[] {
  const stored = safeRead<OpenTab[] | null>(KEYS.tabs, null);
  if (Array.isArray(stored)) {
    const validIds = new Set(notes.map((n) => n.id));
    return stored
      .filter((t) => validIds.has(t.noteId))
      .map((t) => {
        const note = notes.find((n) => n.id === t.noteId);
        return { ...t, title: note ? note.topic : t.title, isDirty: false };
      });
  }
  const first = notes[0];
  return first ? [{ noteId: first.id, title: first.topic, isDirty: false }] : [];
}

export function saveTabs(tabs: OpenTab[]): void {
  safeWrite(KEYS.tabs, tabs);
}

export function loadActiveNoteId(tabs: OpenTab[]): number | null {
  const stored = safeRead<number | null>(KEYS.activeNoteId, undefined as unknown as null);
  if (stored === null) return null;
  if (typeof stored === 'number' && tabs.some((t) => t.noteId === stored)) {
    return stored;
  }
  return tabs[0]?.noteId ?? null;
}

export function saveActiveNoteId(id: number | null): void {
  safeWrite(KEYS.activeNoteId, id);
}

export function todayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function loadActivity(): DailyActivity[] {
  const stored = safeRead<DailyActivity[] | null>(KEYS.activity, null);
  if (Array.isArray(stored) && stored.length > 0) return stored;

  // Seed lightweight baseline activity for the last 14 days so stats are immediately informative
  const list: DailyActivity[] = [];
  const today = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const active = i === 0 || i % 2 === 0 || i === 3 || i === 5;
    list.push({
      date: key,
      activeSeconds: active ? (i === 0 ? 420 : 900 + ((i * 317) % 1800)) : 0,
      keystrokes: active ? (i === 0 ? 140 : 420 + ((i * 211) % 1400)) : 0,
      wordsWritten: active ? (i === 0 ? 32 : 85 + ((i * 97) % 340)) : 0,
      notesCreated: i === 0 ? 0 : i % 4 === 0 ? 1 : 0,
      notesEdited: active ? 1 + (i % 3) : 0,
    });
  }
  return list;
}

export function saveActivity(activity: DailyActivity[]): void {
  safeWrite(KEYS.activity, activity);
}

export function loadScans(): ScanResult[] {
  return safeRead<ScanResult[]>(KEYS.scans, []);
}

export function saveScans(scans: ScanResult[]): void {
  safeWrite(KEYS.scans, scans.slice(0, 50));
}

export function loadCmdHistory(): string[] {
  return safeRead<string[]>(KEYS.cmdHistory, []);
}

export function saveCmdHistory(history: string[]): void {
  safeWrite(KEYS.cmdHistory, history.slice(0, 200));
}

export function loadAiMessages(): AiMessage[] {
  return safeRead<AiMessage[]>(KEYS.aiMessages, []);
}

export function saveAiMessages(messages: AiMessage[]): void {
  safeWrite(KEYS.aiMessages, messages.slice(-60));
}
