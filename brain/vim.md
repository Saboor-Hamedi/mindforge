# Vim & Neovim Modal Editing

MindForge is a pure Neovim-first modal editor with counts (`3j`, `2dd`, `15G`), text objects, marks, macros, sticky column (`curswant`), and OS clipboard sync.

## Modes (Shown in LunaLine)

- **`NORMAL`**: Motions, operators, folding, search, and commands. Uses a **Block** caret.
- **`INSERT`**: Standard typing, auto-pairs, and completions (`Esc` returns to Normal). Uses a **Beam** caret (`vim.g.caret = "block"` overrides).
- **`VISUAL` (`v`) / `V-LINE` (`V`)**: Character-wise and line-wise selection.
- **`:COMMAND` (`:` or `Ctrl+Shift+;`)**: Bottom Ex command bar with live autocomplete, inline ghost text, and history. Works in **Editor Normal mode**, inside the **Agent panel** (outside the composer), and inside the **Sidebar** (outside text inputs).

## Entering Insert & Visual Modes

| Key | Action |
| :--- | :--- |
| `i` / `I` | Insert before cursor / at line start |
| `a` / `A` | Append after cursor / at line end |
| `o` / `O` | New line below / above and enter Insert |
| `v` / `V` | Visual character / Visual Line selection |
| `Esc` | Return to Normal mode |

## Editing, Undo, Marks & Macros

- **Operators**: `d` delete, `c` change, `y` yank, `p`/`P` paste, `D`/`C` to end of line, `r<char>` replace char, `~` toggle case, `>>`/`<<` indent/dedent.
- **Undo / Redo**: `u` undo, `Ctrl+R` redo (per-file history).
- **Numbers**: `Ctrl+A` increment, `Ctrl+X` decrement number under cursor.
- **Marks**: `m<a-z>` set mark, `'<a-z>` jump to mark.
- **Macros**: `q<a-z>` start/stop recording, `@<a-z>` replay macro.
- **Search**: `/pattern` forward, `?pattern` backward, `*`/`#` word under cursor, `n`/`N` next/prev match.

## ShowCmd HUD & Config

The bottom-right **ShowCmd HUD** displays pending operators (`d`, `40j`, `ci"`), search queries, and commands (`vim.opt.showcmd = true`). For motions and text objects see `motions.md`; for `.mindforge/init.lua` and modular `require("plugins.*")` see `init-lua-guide.md`.
