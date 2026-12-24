import { AppDataDocChunk, AppDataIndexSnapshot, AppSettings } from '../types';
import { IDE_DOC_PAGES, KEYBOARD_SHORTCUTS } from '../data/ideDocs';
import { MARKETPLACE_PLUGINS } from '../data/plugins';
import { COMMAND_CATALOG } from './commands';
import { SETTINGS_SCHEMA_DOCS } from './vscodeImport';

const APPDATA_INDEX_KEY = 'mindforge_appdata_index_v1';
const APPDATA_ROOT_DIR = '~/.mindforge/appData';

function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return Array.from(new Set(words)).slice(0, 60);
}

/**
 * Indexes all IDE documentation, settings schema, keyboard shortcuts, installed packages/plugins,
 * and database connection profiles into the persistent AppData index so both the user and the
 * built-in AI Agent can query and understand every IDE capability.
 */
export function buildAppDataIndex(settings: AppSettings): AppDataIndexSnapshot {
  const chunks: AppDataDocChunk[] = [];

  // 1. Index all IDE documentation pages & sections
  for (const page of IDE_DOC_PAGES) {
    if (page.sections.length === 0) {
      chunks.push({
        id: `doc:${page.id}`,
        source: 'doc',
        title: page.title,
        section: page.group,
        content: `${page.title}: ${page.subtitle}`,
        keywords: extractKeywords(`${page.title} ${page.subtitle} ${page.group}`),
      });
      continue;
    }

    for (const sec of page.sections) {
      const parts = [sec.body];
      if (sec.bullets?.length) {
        parts.push(sec.bullets.map((b) => `- ${b}`).join('\n'));
      }
      if (sec.example) {
        parts.push(`Example (${sec.example.title}):\n${sec.example.code}`);
      }
      const combined = parts.join('\n');
      chunks.push({
        id: `doc:${page.id}#${sec.id}`,
        source: 'doc',
        title: `${page.title} — ${sec.heading}`,
        section: page.group,
        content: combined,
        keywords: extractKeywords(`${page.title} ${sec.heading} ${page.group} ${combined}`),
      });
    }
  }

  // 2. Index every setting in SETTINGS_SCHEMA_DOCS (VS Code JSON key + Neovim Lua key)
  for (const s of SETTINGS_SCHEMA_DOCS) {
    const content = `Setting "${s.label}" (${s.category}): settings.json key "${s.key}", init.lua key "${s.luaKey}", default ${s.defaultValue}. ${s.description}`;
    chunks.push({
      id: `setting:${s.key}`,
      source: 'setting',
      title: `${s.label} (${s.key})`,
      section: s.category,
      content,
      keywords: extractKeywords(`${s.label} ${s.key} ${s.luaKey} ${s.category} ${s.description}`),
    });
  }

  // 3. Index keyboard shortcuts & custom user keybindings
  const shortcutLines = KEYBOARD_SHORTCUTS.map((s) => `${s.keys.join('+')}: ${s.action} [${s.category}]`);
  const customKeyLines = (settings.keybindings ?? []).map((k) => `${k.keys}: ${k.label} [${k.category}]`);
  chunks.push({
    id: 'shortcuts:all',
    source: 'shortcut',
    title: 'IDE Keyboard Shortcuts & Custom Keybindings',
    section: 'Reference',
    content: [...shortcutLines, ...customKeyLines].join('\n'),
    keywords: extractKeywords(`keyboard shortcuts keybindings hotkeys ${shortcutLines.join(' ')} ${customKeyLines.join(' ')}`),
  });

  // 3b. Index all floating colon commands
  const cmdLines = COMMAND_CATALOG.map((c) => `${c.usage}: ${c.description} [${c.category}]`);
  chunks.push({
    id: 'commands:all',
    source: 'command',
    title: 'IDE Colon Commands (:command dock)',
    section: 'Reference',
    content: cmdLines.join('\n'),
    keywords: extractKeywords(`colon commands dock ${cmdLines.join(' ')}`),
  });

  // 4. Index installed packages & plugins in ~/.mindforge/appData/packages/
  const disabledSet = new Set(settings.disabledPlugins ?? []);
  const packages = (settings.installedPlugins ?? []).map((id) => {
    const meta = MARKETPLACE_PLUGINS.find((p) => p.id === id);
    const enabled = !disabledSet.has(id);
    const installPath = `${APPDATA_ROOT_DIR}/packages/${id}`;
    const pkgSummary = meta
      ? `${meta.name} (${id}) by ${meta.publisher} [${meta.category}] — ${enabled ? 'enabled' : 'disabled'} at ${installPath}. ${meta.description}`
      : `${id} — ${enabled ? 'enabled' : 'disabled'} at ${installPath}`;

    chunks.push({
      id: `plugin:${id}`,
      source: 'plugin',
      title: meta ? `${meta.name} (${id})` : id,
      section: 'Packages',
      content: pkgSummary,
      keywords: extractKeywords(`plugin package extension appdata ${pkgSummary}`),
    });

    return {
      id,
      name: meta?.name ?? id,
      publisher: meta?.publisher ?? 'local',
      category: meta?.category ?? 'Extension',
      enabled,
      installPath,
    };
  });

  // 5. Index database connections in ~/.mindforge/appData/databases.json
  const databases = (settings.databaseConnections ?? []).map((conn) => {
    const active = conn.id === settings.activeDatabaseId;
    const target =
      conn.dialect === 'sqlite'
        ? conn.filePath || conn.database
        : `${conn.host}:${conn.port}/${conn.database}`;
    const summary = `Database "${conn.name}" (${conn.dialect.toUpperCase()}) -> ${target} | user=${conn.username || 'local'} | ssl=${conn.sslMode} | pool=${conn.poolSize} | readOnly=${conn.readOnly} | active=${active}`;
    chunks.push({
      id: `db:${conn.id}`,
      source: 'database',
      title: `DB: ${conn.name} (${conn.dialect})`,
      section: 'Databases',
      content: summary,
      keywords: extractKeywords(`database sql connection postgresql mariadb mysql sqlite ${summary}`),
    });

    return {
      id: conn.id,
      name: conn.name,
      dialect: conn.dialect,
      target,
      active,
      readOnly: conn.readOnly,
    };
  });

  return {
    version: '1.0.0',
    appDataDir: APPDATA_ROOT_DIR,
    indexedAt: new Date().toISOString(),
    files: {
      docsIndexPath: `${APPDATA_ROOT_DIR}/docs-index.json`,
      packagesManifestPath: `${APPDATA_ROOT_DIR}/packages.json`,
      databasesConfigPath: `${APPDATA_ROOT_DIR}/databases.json`,
    },
    stats: {
      docPages: IDE_DOC_PAGES.length,
      docChunks: chunks.length,
      settingsCount: SETTINGS_SCHEMA_DOCS.length,
      shortcutsCount: KEYBOARD_SHORTCUTS.length + (settings.keybindings?.length ?? 0),
      installedPackages: packages.length,
      databaseConnections: databases.length,
    },
    packages,
    databases,
    chunks,
  };
}

export function saveAppDataIndex(snapshot: AppDataIndexSnapshot): void {
  try {
    window.localStorage.setItem(APPDATA_INDEX_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadAppDataIndex(): AppDataIndexSnapshot | null {
  try {
    const raw = window.localStorage.getItem(APPDATA_INDEX_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AppDataIndexSnapshot;
  } catch {
    return null;
  }
}

export function syncAppDataIndex(settings: AppSettings): AppDataIndexSnapshot {
  const snapshot = buildAppDataIndex(settings);
  saveAppDataIndex(snapshot);
  return snapshot;
}

/**
 * Scores and retrieves the most relevant IDE AppData documentation, settings, packages,
 * and database profiles for any user question sent to the AI Agent.
 */
export function buildAgentIdeKnowledgeContext(
  userPrompt: string,
  index: AppDataIndexSnapshot,
  maxChunks = 8
): string {
  const queryTerms = extractKeywords(userPrompt);
  const promptLower = userPrompt.toLowerCase();

  const scored = index.chunks.map((chunk) => {
    let score = 0;
    const titleLower = chunk.title.toLowerCase();
    const contentLower = chunk.content.toLowerCase();
    const keywordSet = new Set(chunk.keywords);

    for (const term of queryTerms) {
      if (titleLower.includes(term)) score += 6;
      if (keywordSet.has(term)) score += 3;
      if (contentLower.includes(term)) score += 1.5;
    }

    // Boost core overview / shortcuts / databases / plugins when user asks IDE-level questions
    if (/\b(ide|mindforge|setting|shortcut|keybind|plugin|package|appdata|lua|nvim|neovim|docs?|how to|how do i|cursor|caret|fold|split|diff|debug)\b/i.test(promptLower)) {
      if (chunk.source === 'doc' || chunk.source === 'shortcut') score += 1.5;
    }
    if (/\b(sql|database|db|postgres|postgresql|mariadb|mysql|sqlite|connect|driver|psycopg|pymysql)\b/i.test(promptLower)) {
      if (chunk.source === 'database' || chunk.section === 'Databases' || chunk.section === 'Python') score += 4;
    }
    if (/\b(plugin|extension|package|install|marketplace|ruff|black|pylance|gitsigns)\b/i.test(promptLower)) {
      if (chunk.source === 'plugin') score += 4;
    }

    return { chunk, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const selected = scored.slice(0, maxChunks).filter((x) => x.score > 0);
  const fallbackDocs =
    selected.length > 0
      ? selected.map((x) => x.chunk)
      : index.chunks.filter((c) => c.source === 'doc' || c.source === 'database').slice(0, 5);

  const activeDb = index.databases.find((d) => d.active);
  const enabledPackages = index.packages.filter((p) => p.enabled).map((p) => p.id);

  const lines: string[] = [
    `APPDATA LOCATION: ${index.appDataDir}`,
    `INDEXED FILES: ${index.files.docsIndexPath}, ${index.files.packagesManifestPath}, ${index.files.databasesConfigPath}`,
    `INDEX STATS: ${index.stats.docPages} doc pages, ${index.stats.settingsCount} settings, ${index.stats.installedPackages} installed packages, ${index.stats.databaseConnections} database profiles (indexed ${index.indexedAt})`,
    `ENABLED PACKAGES (${enabledPackages.length}): ${enabledPackages.join(', ') || '(none)'}`,
    `ACTIVE DATABASE: ${activeDb ? `${activeDb.name} (${activeDb.dialect.toUpperCase()} -> ${activeDb.target}${activeDb.readOnly ? ', READ-ONLY' : ''})` : '(none)'}`,
    `ALL CONFIGURED DATABASES: ${index.databases.map((d) => `${d.name} [${d.dialect}]`).join(', ') || '(none)'}`,
    '',
    'MATCHING IDE DOCUMENTATION & REFERENCE CHUNKS:',
  ];

  for (const chunk of fallbackDocs) {
    const trimmed = chunk.content.length > 900 ? `${chunk.content.slice(0, 900)}...` : chunk.content;
    lines.push(`--- [${chunk.source.toUpperCase()} · ${chunk.section}] ${chunk.title} ---\n${trimmed}`);
  }

  return lines.join('\n');
}
