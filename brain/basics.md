# MindForge Basics

Working with your notes in MindForge is straightforward, fast, and completely reliable.

---

## Creating & Writing Notes

Press **Ctrl + N** anywhere in the app to create a new note. MindForge immediately opens a blank canvas ready for typing.

### Automatic Saving
You never have to worry about losing your work. MindForge automatically saves your writing to the local SQLite database after 1.2 seconds of typing idle time.
- Press **Ctrl + S** anytime for an instant manual save confirmation.
- The status dock at the bottom confirms when your note is safely stored.
- An asterisk indicator appears next to the title whenever unsaved changes exist.

---

## Task Checklists & Organization

Create and manage interactive task lists directly in your notes:
- Type `- [ ] Task item` to create a checklist row.
- Press **Ctrl+Shift+X** to flip `- [ ]` to `- [x]` (or vice versa).
- In **Visual Mode**, select multiple rows and press **Ctrl+Shift+X** to toggle all selected tasks simultaneously.
- Checklists automatically persist to the database upon toggle.

---

## Inline Live Markdown (`Ctrl + E`)

Switch effortlessly between two viewing experiences:
- **Inline Live Markdown Mode**: Headings, blockquotes, code blocks, tables, and task checkboxes render in real time right where you write.
- **Raw Monospace Mode**: Clean, distraction-free plaintext editing for exact syntax precision.

---

## Distraction-Free Zen Mode (`Ctrl + .`)

Press **Ctrl + .** (or type `:zen`) to clear away window chrome (titlebar, tabs, sidebar, preview) and enter pure distraction-free focus:
- Only your active editor canvas and the bottom status dock remain visible.
- If you need the sidebar or AI assistant while in Zen mode, press **Ctrl + B** or **Ctrl + Shift + I** to reveal them instantly without leaving Zen mode.
- Use command bar controls (`:titlebar`, `:sidebar`, `:tabs`, `:ai`, `:preview`) to customize exactly which surfaces you want to see.

---

## Managing Your Notes Library

The sidebar provides instant access to your notes:
- **Toggle Sidebar**: Press **Ctrl + B** or click the sidebar toggle icon.
- **Load a Note**: Click any note in the list to load it immediately into the editor.
- **Rename Note**: Press **Ctrl + R** to open the quick rename dialog. Type your new title and press Enter.
- **Delete Note**: Press **Ctrl + Shift + D** (or type `:d` / `:delete` in command mode) to open the confirmation modal. Confirm with Enter or dismiss with Esc.

---

## Fast Fuzzy Note Search

Press **Ctrl + P** to open the lightning-fast fuzzy search overlay:
- Start typing any word or phrase from a note title or body content.
- Use **Up** and **Down** arrow keys to navigate the filtered results.
- Press **Enter** to open the selected note immediately.
- Press **Esc** to close search and return to your note.

---

## Built-in Terminal Dock (`Ctrl + J`)

Press **Ctrl + J** to toggle the integrated terminal at the bottom of the screen to run terminal commands, compile code, or inspect git repositories without leaving MindForge.

---

## Pure Neovim Modal Editing

MindForge is a pure Neovim-first modal editor (`NORMAL`, `INSERT`, `VISUAL`, `V-LINE`, `:COMMAND`). Configure all editor options, themes, and custom keymaps inside `.mindforge/init.lua` and save (`:w` or `Ctrl + S`) to hot-reload.
