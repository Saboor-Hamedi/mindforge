import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createWorkspaceLuaModuleResolver,
  evaluateLuaConfig,
  serializeSettingsToLua,
} from '../src/utils/luaEngine';
import {
  importVsCodeSettingsJson,
  serializeSettingsToVsCodeJson,
} from '../src/features/settings/utils/settingsJsonSync';
import { DEFAULT_SETTINGS } from '../src/utils/storage';

describe('Modular init.lua require() & Terminal Configuration Sync', () => {
  it('parses mindforge.terminal and mindforge.editor blocks and round-trips via serializeSettingsToLua', () => {
    const lua = `
mindforge.terminal({
  default_profile = "pwsh",
  cursor_style = "bar",
  cursor_blink = false,
  font_size = 15,
  scrollback = 25000,
  confirm_kill_all = false,
})

mindforge.editor({
  auto_save = false,
  sidebar_font_size = 14,
})
`;
    const res = evaluateLuaConfig(lua);
    assert.equal(res.diagnostics.filter((d) => d.severity === 'error').length, 0);
    assert.equal(res.settingsPatch.terminalDefaultProfile, 'pwsh');
    assert.equal(res.settingsPatch.terminalCursorStyle, 'bar');
    assert.equal(res.settingsPatch.terminalCursorBlink, false);
    assert.equal(res.settingsPatch.terminalFontSize, 15);
    assert.equal(res.settingsPatch.terminalScrollback, 25000);
    assert.equal(res.settingsPatch.terminalConfirmKillAll, false);
    assert.equal(res.settingsPatch.autoSave, false);
    assert.equal(res.settingsPatch.sidebarFontSize, 14);

    const serialized = serializeSettingsToLua(
      { ...DEFAULT_SETTINGS, ...res.settingsPatch },
      []
    );
    assert.match(serialized, /mindforge\.terminal\(\{/);
    assert.match(serialized, /default_profile = "pwsh"/);
    assert.match(serialized, /cursor_style = "bar"/);
    assert.match(serialized, /font_size = 15/);
    assert.match(serialized, /scrollback = 25000/);
    assert.match(serialized, /confirm_kill_all = false/);
  });

  it('resolves modular require("plugins.terminal") from workspace files and guards against circular require', () => {
    const files = [
      {
        path: '.mindforge/lua/plugins/terminal.lua',
        content: `
mindforge.terminal({
  default_profile = "git-bash",
  cursor_style = "underline",
  font_size = 14,
})
require("plugins.cycle_a")
`,
      },
      {
        path: '.mindforge/lua/plugins/cycle_a.lua',
        content: `
require("plugins.terminal")
vim.keymap.set("n", "<leader>tt", ":term", { desc = "Quick terminal" })
`,
      },
    ];
    const resolveModule = createWorkspaceLuaModuleResolver(files);
    const rootLua = `
vim.g.mapleader = " "
require("plugins.terminal")
`;
    const res = evaluateLuaConfig(rootLua, { resolveModule });
    assert.equal(res.settingsPatch.terminalDefaultProfile, 'git-bash');
    assert.equal(res.settingsPatch.terminalCursorStyle, 'underline');
    assert.equal(res.settingsPatch.terminalFontSize, 14);
    assert.ok(res.keymaps.some((k) => k.lhs === '<leader>tt' && k.rhs === ':term'));
    assert.ok(res.diagnostics.some((d) => d.severity === 'warning' && d.message.includes('circular')));
  });

  it('round-trips all terminal settings through VS Code-compatible settings.json', () => {
    const rawJson = JSON.stringify({
      'terminal.integrated.defaultProfile': 'zsh',
      'terminal.integrated.cursorStyle': 'line',
      'terminal.integrated.cursorBlinking': false,
      'terminal.integrated.fontSize': 16,
      'terminal.integrated.scrollback': 20000,
      'mindforge.terminal.confirmKillAll': false,
    });
    const imported = importVsCodeSettingsJson(rawJson, DEFAULT_SETTINGS);
    assert.equal(imported.ok, true);
    assert.equal(imported.patch.terminalDefaultProfile, 'zsh');
    assert.equal(imported.patch.terminalCursorStyle, 'bar');
    assert.equal(imported.patch.terminalCursorBlink, false);
    assert.equal(imported.patch.terminalFontSize, 16);
    assert.equal(imported.patch.terminalScrollback, 20000);
    assert.equal(imported.patch.terminalConfirmKillAll, false);

    const outJson = serializeSettingsToVsCodeJson({ ...DEFAULT_SETTINGS, ...imported.patch });
    const parsed = JSON.parse(outJson) as Record<string, unknown>;
    assert.equal(parsed['terminal.integrated.defaultProfile'], 'zsh');
    assert.equal(parsed['terminal.integrated.cursorStyle'], 'bar');
    assert.equal(parsed['terminal.integrated.cursorBlinking'], false);
    assert.equal(parsed['terminal.integrated.fontSize'], 16);
    assert.equal(parsed['terminal.integrated.scrollback'], 20000);
    assert.equal(parsed['mindforge.terminal.confirmKillAll'], false);
  });
});
