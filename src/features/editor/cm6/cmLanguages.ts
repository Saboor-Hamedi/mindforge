/**
 * @file src/features/editor/cm6/cmLanguages.ts
 * @description Fast incremental CodeMirror 6 language extensions mapped to MF IDE CodeLanguage values.
 */
import { Extension } from '@codemirror/state';
import { StreamLanguage } from '@codemirror/language';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { sql, PostgreSQL, MySQL, MariaSQL, SQLite } from '@codemirror/lang-sql';
import { markdown } from '@codemirror/lang-markdown';
import { rust } from '@codemirror/lang-rust';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { CodeLanguage, SqlDialect } from '../../../types';

const luaLang = StreamLanguage.define(lua);
const shellLang = StreamLanguage.define(shell);
const tomlLang = StreamLanguage.define(toml);

export function getCmLanguageExtension(
  language: CodeLanguage,
  fileName: string,
  sqlDialect: SqlDialect = 'postgresql'
): Extension {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.tsx')) {
    return javascript({ typescript: true, jsx: true });
  }
  if (lowerName.endsWith('.jsx')) {
    return javascript({ jsx: true });
  }
  if (lowerName.endsWith('.toml')) {
    return tomlLang;
  }
  if (lowerName.endsWith('.sh') || lowerName.endsWith('.bash') || lowerName.endsWith('.zsh')) {
    return shellLang;
  }

  switch (language) {
    case 'typescript':
      return javascript({ typescript: true, jsx: false });
    case 'javascript':
      return javascript({ jsx: false });
    case 'python':
      return python();
    case 'html':
      return html();
    case 'css':
      return css();
    case 'json':
      return json();
    case 'sql': {
      const dialect =
        sqlDialect === 'mysql'
          ? MySQL
          : sqlDialect === 'mariadb'
            ? MariaSQL
            : sqlDialect === 'sqlite'
              ? SQLite
              : PostgreSQL;
      return sql({ dialect });
    }
    case 'markdown':
      return markdown();
    case 'rust':
      return rust();
    case 'lua':
      return luaLang;
    default:
      return [];
  }
}
