import scaleMd from '../../brain/scale.md?raw';
import purposeMd from '../../brain/purpose.md?raw';
import ideArchitectureMd from '../../brain/ide-architecture.md?raw';
import ideGuideMd from '../../brain/ide-guide.md?raw';
import welcomeMd from '../../brain/welcome.md?raw';
import basicsMd from '../../brain/basics.md?raw';
import shortcutsMd from '../../brain/shortcuts.md?raw';
import vimMd from '../../brain/vim.md?raw';
import motionsMd from '../../brain/motions.md?raw';
import featuresMd from '../../brain/features.md?raw';
import scanMd from '../../brain/scan.md?raw';
import terminalMd from '../../brain/terminal.md?raw';
import lspMasonMd from '../../brain/lsp-mason.md?raw';
import initLuaGuideMd from '../../brain/init-lua-guide.md?raw';
import changelogMd from '../../brain/changelog.md?raw';
import { DocItem } from '../types';

export const BRAIN_DOCS: DocItem[] = [
  { id: 'scale', title: 'Agent Scale & Playbook', filename: 'scale.md', icon: '◈', content: scaleMd },
  { id: 'purpose', title: 'Purpose & Vision', filename: 'purpose.md', icon: '◈', content: purposeMd },
  { id: 'ide-architecture', title: 'IDE Architecture & Reference', filename: 'ide-architecture.md', icon: '◈', content: ideArchitectureMd },
  { id: 'ide-guide', title: 'IDE Guide', filename: 'ide-guide.md', icon: '◈', content: ideGuideMd },
  { id: 'welcome', title: 'Welcome', filename: 'welcome.md', icon: '📖', content: welcomeMd },
  { id: 'basics', title: 'Basics', filename: 'basics.md', icon: '⚡', content: basicsMd },
  { id: 'shortcuts', title: 'Shortcuts', filename: 'shortcuts.md', icon: '⌨', content: shortcutsMd },
  { id: 'vim', title: 'Vim & Neovim', filename: 'vim.md', icon: '⚔', content: vimMd },
  { id: 'motions', title: 'Motions', filename: 'motions.md', icon: '⌘', content: motionsMd },
  { id: 'features', title: 'Features', filename: 'features.md', icon: '🚀', content: featuresMd },
  { id: 'lsp-mason', title: 'LSP & Mason', filename: 'lsp-mason.md', icon: '⚙', content: lspMasonMd },
  { id: 'init-lua-guide', title: 'init.lua Guide', filename: 'init-lua-guide.md', icon: '☾', content: initLuaGuideMd },
  { id: 'scan', title: 'WebScan', filename: 'scan.md', icon: '🌐', content: scanMd },
  { id: 'terminal', title: 'Terminal', filename: 'terminal.md', icon: '💻', content: terminalMd },
  { id: 'changelog', title: 'Changelog', filename: 'changelog.md', icon: '✦', content: changelogMd },
];
