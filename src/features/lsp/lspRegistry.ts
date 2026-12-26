/**
 * @file src/features/lsp/lspRegistry.ts
 * @description Mason-style Neovim LSP server registry for MF IDE.
 * Defines installable language servers, supported languages, install recipes, and stdio commands.
 */
import { CodeLanguage } from '../../types';

export type LspServerId =
  | 'pyright'
  | 'ruff'
  | 'typescript-language-server'
  | 'vscode-langservers-extracted'
  | 'emmet-language-server'
  | 'prettier'
  | 'lua-language-server'
  | 'rust-analyzer'
  | (string & {});

export interface LspServerSpec {
  id: LspServerId;
  name: string;
  masonName: string;
  aliases: string[];
  languages: CodeLanguage[];
  monogram: string;
  color: string;
  installer: 'npm' | 'pip' | 'system';
  packages: string[];
  description: string;
  homepage: string;
}

export interface LspServerStatus {
  id: LspServerId;
  installed: boolean;
  running: boolean;
  source: 'mason' | 'system' | 'none';
  binaryPath: string | null;
  installDir: string;
  lastError: string | null;
}

export const MASON_LSP_SERVERS: LspServerSpec[] = [
  {
    id: 'pyright',
    name: 'Pyright',
    masonName: 'pyright',
    aliases: ['py', 'python', 'pylsp', 'basedpyright'],
    languages: ['python'],
    monogram: 'Py',
    color: '#3B82F6',
    installer: 'npm',
    packages: ['pyright'],
    description:
      'Static type checker and language server for Python (diagnostics, hover types, completions, auto-imports).',
    homepage: 'https://github.com/microsoft/pyright',
  },
  {
    id: 'ruff',
    name: 'Ruff LSP',
    masonName: 'ruff',
    aliases: ['ruff-lsp'],
    languages: ['python'],
    monogram: 'Rf',
    color: '#8B5CF6',
    installer: 'pip',
    packages: ['ruff'],
    description:
      'Extremely fast Python linter and formatter language server written in Rust (`ruff server`).',
    homepage: 'https://docs.astral.sh/ruff/',
  },
  {
    id: 'typescript-language-server',
    name: 'TypeScript LSP',
    masonName: 'ts_ls',
    aliases: ['ts', 'tsserver', 'ts_ls', 'js', 'javascript', 'typescript'],
    languages: ['typescript', 'javascript'],
    monogram: 'TS',
    color: '#0EA5E9',
    installer: 'npm',
    packages: ['typescript-language-server', 'typescript'],
    description:
      'Full TypeScript & JavaScript language server powered by tsserver (diagnostics, types, definitions, auto-imports).',
    homepage: 'https://github.com/typescript-language-server/typescript-language-server',
  },
  {
    id: 'vscode-langservers-extracted',
    name: 'HTML / CSS / JSON LSP',
    masonName: 'html-lsp / css-lsp / json-lsp',
    aliases: ['html', 'html-lsp', 'css', 'css-lsp', 'cssls', 'json', 'json-lsp', 'jsonls', 'eslint-lsp', 'web'],
    languages: ['html', 'css', 'json'],
    monogram: 'Web',
    color: '#F59E0B',
    installer: 'npm',
    packages: ['vscode-langservers-extracted'],
    description:
      'Official VS Code language servers for HTML, CSS, and JSON schema validation & completions.',
    homepage: 'https://github.com/hrsh7th/vscode-langservers-extracted',
  },
  {
    id: 'emmet-language-server',
    name: 'Emmet Language Server',
    masonName: 'emmet-language-server',
    aliases: ['emmet', 'emmet-ls', 'emmet-language-server'],
    languages: ['html', 'css', 'typescript', 'javascript'],
    monogram: 'Em',
    color: '#10B981',
    installer: 'npm',
    packages: ['@olrtg/emmet-language-server'],
    description:
      'Full Emmet LSP for HTML, CSS, and JSX/TSX abbreviation expansion and completions.',
    homepage: 'https://github.com/olrtg/emmet-language-server',
  },
  {
    id: 'prettier',
    name: 'Prettier Formatter',
    masonName: 'prettier',
    aliases: ['prettier', 'prettierd'],
    languages: ['html', 'css', 'javascript', 'typescript', 'json', 'markdown'],
    monogram: 'Pr',
    color: '#EC4899',
    installer: 'npm',
    packages: ['prettier'],
    description:
      'Opinionated code formatter for HTML, CSS, JavaScript, TypeScript, JSON, and Markdown.',
    homepage: 'https://prettier.io',
  },
  {
    id: 'lua-language-server',
    name: 'Lua Language Server',
    masonName: 'lua_ls',
    aliases: ['lua', 'lua_ls', 'sumneko'],
    languages: ['lua'],
    monogram: 'Lua',
    color: '#6366F1',
    installer: 'system',
    packages: ['lua-language-server'],
    description:
      'Neovim Lua language server (`lua_ls`) for init.lua diagnostics, type annotations, and API completions.',
    homepage: 'https://luals.github.io/',
  },
  {
    id: 'rust-analyzer',
    name: 'rust-analyzer',
    masonName: 'rust_analyzer',
    aliases: ['rust', 'rs', 'rust_analyzer'],
    languages: ['rust'],
    monogram: 'Rs',
    color: '#EA580C',
    installer: 'system',
    packages: ['rust-analyzer'],
    description:
      'Official Rust language server with Cargo workspace analysis, macro expansion, and inline diagnostics.',
    homepage: 'https://rust-analyzer.github.io/',
  },
];

export function findLspServerByQuery(query: string): LspServerSpec | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return (
    MASON_LSP_SERVERS.find(
      (s) =>
        s.id.toLowerCase() === q ||
        s.masonName.toLowerCase() === q ||
        s.name.toLowerCase() === q ||
        s.aliases.some((a) => a.toLowerCase() === q)
    ) ?? null
  );
}

export function getLspServersForLanguage(language: CodeLanguage): LspServerSpec[] {
  return MASON_LSP_SERVERS.filter((s) => s.languages.includes(language));
}
