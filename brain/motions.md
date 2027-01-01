# Vim Motions, Text Objects & Folding

High-density reference for moving, selecting, editing, and folding in Normal mode.

## Navigation Motions

| Key | Movement |
| :--- | :--- |
| `h` / `j` / `k` / `l` | Left / Down / Up / Right (supports counts like `10j`) |
| `w` / `b` / `e` | Next word / Previous word / End of word (`W`/`B`/`E` for WORDs) |
| `0` / `^` / `$` | Line start / First non-blank / Line end |
| `f<c>` / `F<c>` | Jump onto next / previous `<c>` on line (`t`/`T` stops before `<c>`; `;`/`,` repeats) |
| `%` | Jump to matching bracket `()`, `{}`, `[]` |
| `{` / `}` | Previous / Next blank-line paragraph |
| `Ctrl+D` / `Ctrl+U` | Half-page down / up |
| `gg` / `G` / `<N>G` | File top / File bottom / Line `N` |

## Text Objects (`operator + i/a + target`)

Place your cursor **anywhere inside** the delimiter, word, or paragraph—no need to move to the start.

- **Operators**: `v` (select), `d` (delete), `c` (change), `y` (yank)
- **Scope**: `i` = **inner** (content only) · `a` = **around** (content + delimiters or trailing blank line)
- **Targets**: `'` · `"` · `` ` `` · `(` / `)` · `[` / `]` · `{` / `}` · `w` (word) · `p` (paragraph)

| Example | Effect |
| :--- | :--- |
| `ci"` / `da"` | Change inside `"..."` / Delete `"..."` including quotes |
| `vi(` / `ya{` | Select inside `(...)` / Yank `{...}` including braces |
| `diw` / `ciw` | Delete / Change word under cursor |
| `vip` / `vap` | Select inner paragraph / paragraph + adjacent blank line |
| `yip` / `dap` / `cip` | Yank inner paragraph / Delete paragraph + blank line / Change paragraph |

## Search & Code Folding

| Key | Action |
| :--- | :--- |
| `/text` / `?text` | Search forward / backward (`n` next, `N` previous) |
| `*` / `#` | Search word under cursor forward / backward |
| `za` / `zc` / `zo` | Toggle / Close / Open fold under cursor |
| `zM` / `zR` | Fold all top-level blocks / Unfold all blocks |
