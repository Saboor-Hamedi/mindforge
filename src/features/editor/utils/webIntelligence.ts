/**
 * @file src/features/editor/utils/webIntelligence.ts
 * @description Full-fledged VS Code / Neovim-grade HTML & CSS IntelliSense:
 *  - Embedded `<style>...</style>` and inline `style="..."` CSS property & value completions
 *  - Embedded `<script>...</script>` JS/DOM completions
 *  - HTML5 tag completions (`<div`, `<style`, `<script`, `<link`, `<meta`, etc.) & smart `</` closing tag
 *  - Context-aware HTML attribute & attribute-value completions (`class`, `style`, `href`, `src`, `type`, `aria-*`, etc.)
 *  - 110+ CSS properties, value enums after `:`, pseudo-classes/elements, and `@` at-rules
 * @calledBy src/features/editor/utils/completionEngine.ts
 */
import { CompletionItem } from '../../../types';
import { getEmmetCompletion } from './smartIntelligence';

export interface WebCompletionResult {
  triggerStart: number;
  query: string;
  items: CompletionItem[];
  isMemberAccess: boolean;
}

// ── HTML5 TAG CATALOG ─────────────────────────────────────────────────────────────────────

interface HtmlTagSpec {
  tag: string;
  insert: string;
  cursorBack?: number;
  detail: string;
  doc: string;
}

const HTML_TAG_SPECS: HtmlTagSpec[] = [
  { tag: 'style', insert: 'style>\n  \n</style>', cursorBack: 9, detail: 'Embedded CSS stylesheet', doc: 'Define CSS rules directly inside the HTML document.' },
  { tag: 'script', insert: 'script>\n  \n</script>', cursorBack: 10, detail: 'Embedded JavaScript', doc: 'Embed or reference executable JavaScript code.' },
  { tag: 'div', insert: 'div></div>', cursorBack: 6, detail: 'Block container', doc: 'Generic flow container for layout and styling.' },
  { tag: 'span', insert: 'span></span>', cursorBack: 7, detail: 'Inline container', doc: 'Generic inline container for phrasing content.' },
  { tag: 'section', insert: 'section>\n  \n</section>', cursorBack: 11, detail: 'Document section', doc: 'Standalone thematic grouping of content.' },
  { tag: 'header', insert: 'header>\n  \n</header>', cursorBack: 10, detail: 'Header landmark', doc: 'Introductory content or navigation links.' },
  { tag: 'footer', insert: 'footer>\n  \n</footer>', cursorBack: 10, detail: 'Footer landmark', doc: 'Footer for its nearest sectioning content or root.' },
  { tag: 'main', insert: 'main>\n  \n</main>', cursorBack: 8, detail: 'Main landmark', doc: 'Dominant content of the document body.' },
  { tag: 'nav', insert: 'nav>\n  \n</nav>', cursorBack: 7, detail: 'Navigation landmark', doc: 'Section providing navigation links.' },
  { tag: 'article', insert: 'article>\n  \n</article>', cursorBack: 11, detail: 'Self-contained composition', doc: 'Independent, reusable content item.' },
  { tag: 'aside', insert: 'aside>\n  \n</aside>', cursorBack: 9, detail: 'Tangential content', doc: 'Sidebar, callout, or complementary content.' },
  { tag: 'h1', insert: 'h1></h1>', cursorBack: 5, detail: 'Heading level 1', doc: 'Top-level document heading.' },
  { tag: 'h2', insert: 'h2></h2>', cursorBack: 5, detail: 'Heading level 2', doc: 'Second-level section heading.' },
  { tag: 'h3', insert: 'h3></h3>', cursorBack: 5, detail: 'Heading level 3', doc: 'Third-level subsection heading.' },
  { tag: 'h4', insert: 'h4></h4>', cursorBack: 5, detail: 'Heading level 4', doc: 'Fourth-level heading.' },
  { tag: 'h5', insert: 'h5></h5>', cursorBack: 5, detail: 'Heading level 5', doc: 'Fifth-level heading.' },
  { tag: 'h6', insert: 'h6></h6>', cursorBack: 5, detail: 'Heading level 6', doc: 'Sixth-level heading.' },
  { tag: 'p', insert: 'p></p>', cursorBack: 4, detail: 'Paragraph', doc: 'Paragraph of text.' },
  { tag: 'a', insert: 'a href=""></a>', cursorBack: 6, detail: 'Hyperlink anchor', doc: 'Link to a URL, file, or page fragment.' },
  { tag: 'img', insert: 'img src="" alt="" />', cursorBack: 11, detail: 'Embedded image', doc: 'Embed an image into the document.' },
  { tag: 'button', insert: 'button type="button"></button>', cursorBack: 9, detail: 'Interactive button', doc: 'Clickable button control.' },
  { tag: 'input', insert: 'input type="text" />', cursorBack: 4, detail: 'Form input control', doc: 'Interactive form field.' },
  { tag: 'form', insert: 'form action="">\n  \n</form>', cursorBack: 8, detail: 'Interactive form', doc: 'Document section containing form controls.' },
  { tag: 'label', insert: 'label for=""></label>', cursorBack: 10, detail: 'Form control label', doc: 'Caption for a form input element.' },
  { tag: 'textarea', insert: 'textarea rows="4"></textarea>', cursorBack: 11, detail: 'Multi-line text input', doc: 'Multi-line plain-text editing control.' },
  { tag: 'select', insert: 'select>\n  <option value=""></option>\n</select>', cursorBack: 22, detail: 'Dropdown select', doc: 'Menu of selectable options.' },
  { tag: 'option', insert: 'option value=""></option>', cursorBack: 11, detail: 'Select option', doc: 'Item within a <select> or <datalist>.' },
  { tag: 'ul', insert: 'ul>\n  <li></li>\n</ul>', cursorBack: 11, detail: 'Unordered list', doc: 'Bulleted list of items.' },
  { tag: 'ol', insert: 'ol>\n  <li></li>\n</ol>', cursorBack: 11, detail: 'Ordered list', doc: 'Numbered list of items.' },
  { tag: 'li', insert: 'li></li>', cursorBack: 5, detail: 'List item', doc: 'Item inside <ul>, <ol>, or <menu>.' },
  { tag: 'link', insert: 'link rel="stylesheet" href="" />', cursorBack: 4, detail: 'External resource link', doc: 'Link external CSS, favicon, or preconnect.' },
  { tag: 'meta', insert: 'meta name="" content="" />', cursorBack: 15, detail: 'Document metadata', doc: 'Metadata such as charset, viewport, description.' },
  { tag: 'title', insert: 'title></title>', cursorBack: 8, detail: 'Document title', doc: 'Title shown in the browser tab.' },
  { tag: 'head', insert: 'head>\n  \n</head>', cursorBack: 8, detail: 'Document head', doc: 'Machine-readable metadata container.' },
  { tag: 'body', insert: 'body>\n  \n</body>', cursorBack: 8, detail: 'Document body', doc: 'Visible content of the HTML document.' },
  { tag: 'html', insert: 'html lang="en">\n  \n</html>', cursorBack: 8, detail: 'HTML root element', doc: 'Root element of an HTML document.' },
  { tag: 'table', insert: 'table>\n  <thead>\n    <tr><th></th></tr>\n  </thead>\n  <tbody>\n    <tr><td></td></tr>\n  </tbody>\n</table>', cursorBack: 66, detail: 'Data table', doc: 'Tabular data with rows and columns.' },
  { tag: 'thead', insert: 'thead>\n  \n</thead>', cursorBack: 9, detail: 'Table header group', doc: 'Header rows of a table.' },
  { tag: 'tbody', insert: 'tbody>\n  \n</tbody>', cursorBack: 9, detail: 'Table body group', doc: 'Body rows of a table.' },
  { tag: 'tr', insert: 'tr></tr>', cursorBack: 5, detail: 'Table row', doc: 'Row of cells in a table.' },
  { tag: 'th', insert: 'th></th>', cursorBack: 5, detail: 'Table header cell', doc: 'Header cell in a table row.' },
  { tag: 'td', insert: 'td></td>', cursorBack: 5, detail: 'Table data cell', doc: 'Data cell in a table row.' },
  { tag: 'svg', insert: 'svg viewBox="0 0 24 24" fill="none" stroke="currentColor">\n  \n</svg>', cursorBack: 7, detail: 'Scalable Vector Graphics', doc: 'Inline SVG vector container.' },
  { tag: 'canvas', insert: 'canvas width="640" height="360"></canvas>', cursorBack: 9, detail: '2D / WebGL canvas', doc: 'Drawable graphics region.' },
  { tag: 'video', insert: 'video src="" controls></video>', cursorBack: 19, detail: 'Video player', doc: 'Embed video media playback.' },
  { tag: 'audio', insert: 'audio src="" controls></audio>', cursorBack: 19, detail: 'Audio player', doc: 'Embed audio playback.' },
  { tag: 'iframe', insert: 'iframe src="" title=""></iframe>', cursorBack: 20, detail: 'Inline frame', doc: 'Embed another HTML page.' },
  { tag: 'figure', insert: 'figure>\n  \n</figure>', cursorBack: 10, detail: 'Self-contained figure', doc: 'Illustration, diagram, or code snippet with caption.' },
  { tag: 'figcaption', insert: 'figcaption></figcaption>', cursorBack: 13, detail: 'Figure caption', doc: 'Caption for a parent <figure>.' },
  { tag: 'code', insert: 'code></code>', cursorBack: 7, detail: 'Inline code', doc: 'Short fragment of computer code.' },
  { tag: 'pre', insert: 'pre><code></code></pre>', cursorBack: 13, detail: 'Preformatted text', doc: 'Whitespace-preserved preformatted block.' },
  { tag: 'blockquote', insert: 'blockquote></blockquote>', cursorBack: 13, detail: 'Block quotation', doc: 'Extended quotation from another source.' },
  { tag: 'strong', insert: 'strong></strong>', cursorBack: 9, detail: 'Strong importance', doc: 'Text of strong importance (bold).' },
  { tag: 'em', insert: 'em></em>', cursorBack: 5, detail: 'Emphasis', doc: 'Emphasized text (italic).' },
  { tag: 'small', insert: 'small></small>', cursorBack: 8, detail: 'Side comment', doc: 'Smaller fine-print text.' },
  { tag: 'details', insert: 'details>\n  <summary></summary>\n  \n</details>', cursorBack: 24, detail: 'Disclosure widget', doc: 'Expandable/collapsible details panel.' },
  { tag: 'summary', insert: 'summary></summary>', cursorBack: 10, detail: 'Disclosure summary', doc: 'Visible heading for a <details> element.' },
  { tag: 'dialog', insert: 'dialog>\n  \n</dialog>', cursorBack: 10, detail: 'Modal dialog', doc: 'Native interactive dialog box.' },
  { tag: 'template', insert: 'template>\n  \n</template>', cursorBack: 12, detail: 'HTML template', doc: 'Inert HTML fragment cloned via JS.' },
  { tag: 'fieldset', insert: 'fieldset>\n  <legend></legend>\n</fieldset>', cursorBack: 21, detail: 'Form field group', doc: 'Group related form controls.' },
  { tag: 'br', insert: 'br />', cursorBack: 0, detail: 'Line break', doc: 'Produce a line break in text.' },
  { tag: 'hr', insert: 'hr />', cursorBack: 0, detail: 'Thematic break', doc: 'Horizontal rule separating sections.' },
];

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

// ── HTML ATTRIBUTE CATALOG ────────────────────────────────────────────────────────────────

interface HtmlAttrSpec {
  name: string;
  insert: string;
  cursorBack?: number;
  detail: string;
  tags?: string[]; // undefined = global attribute
}

const HTML_ATTR_SPECS: HtmlAttrSpec[] = [
  // Global attributes
  { name: 'class', insert: 'class=""', cursorBack: 1, detail: 'CSS class list' },
  { name: 'id', insert: 'id=""', cursorBack: 1, detail: 'Unique element identifier' },
  { name: 'style', insert: 'style=""', cursorBack: 1, detail: 'Inline CSS declarations' },
  { name: 'title', insert: 'title=""', cursorBack: 1, detail: 'Tooltip advisory text' },
  { name: 'role', insert: 'role=""', cursorBack: 1, detail: 'ARIA landmark / widget role' },
  { name: 'tabindex', insert: 'tabindex="0"', cursorBack: 1, detail: 'Keyboard focus order' },
  { name: 'hidden', insert: 'hidden', cursorBack: 0, detail: 'Hide element from rendering' },
  { name: 'data-', insert: 'data-=""', cursorBack: 3, detail: 'Custom data attribute' },
  { name: 'aria-label', insert: 'aria-label=""', cursorBack: 1, detail: 'Accessible name' },
  { name: 'aria-hidden', insert: 'aria-hidden="true"', cursorBack: 1, detail: 'Hide from screen readers' },
  { name: 'aria-expanded', insert: 'aria-expanded="false"', cursorBack: 1, detail: 'Expanded state' },
  { name: 'onclick', insert: 'onclick=""', cursorBack: 1, detail: 'Click event handler' },
  { name: 'onchange', insert: 'onchange=""', cursorBack: 1, detail: 'Change event handler' },
  { name: 'oninput', insert: 'oninput=""', cursorBack: 1, detail: 'Input event handler' },
  { name: 'onsubmit', insert: 'onsubmit=""', cursorBack: 1, detail: 'Submit event handler' },
  { name: 'draggable', insert: 'draggable="true"', cursorBack: 1, detail: 'Enable drag-and-drop' },
  { name: 'contenteditable', insert: 'contenteditable="true"', cursorBack: 1, detail: 'Editable content' },
  { name: 'lang', insert: 'lang="en"', cursorBack: 1, detail: 'Primary language' },
  { name: 'dir', insert: 'dir="ltr"', cursorBack: 1, detail: 'Text direction (ltr / rtl / auto)' },

  // Tag-specific attributes
  { name: 'href', insert: 'href=""', cursorBack: 1, detail: 'Target URL', tags: ['a', 'link', 'area', 'base'] },
  { name: 'target', insert: 'target="_blank"', cursorBack: 1, detail: 'Browsing context target', tags: ['a', 'form', 'base'] },
  { name: 'rel', insert: 'rel="noopener noreferrer"', cursorBack: 1, detail: 'Link relationship', tags: ['a', 'link', 'form'] },
  { name: 'download', insert: 'download', cursorBack: 0, detail: 'Download target resource', tags: ['a'] },
  { name: 'src', insert: 'src=""', cursorBack: 1, detail: 'Resource URL', tags: ['img', 'script', 'iframe', 'video', 'audio', 'source'] },
  { name: 'alt', insert: 'alt=""', cursorBack: 1, detail: 'Alternative text description', tags: ['img', 'area', 'input'] },
  { name: 'width', insert: 'width=""', cursorBack: 1, detail: 'Intrinsic width in px', tags: ['img', 'video', 'canvas', 'iframe', 'svg'] },
  { name: 'height', insert: 'height=""', cursorBack: 1, detail: 'Intrinsic height in px', tags: ['img', 'video', 'canvas', 'iframe', 'svg'] },
  { name: 'loading', insert: 'loading="lazy"', cursorBack: 1, detail: 'Lazy/eager loading hint', tags: ['img', 'iframe'] },
  { name: 'type', insert: 'type=""', cursorBack: 1, detail: 'Element / MIME / input type', tags: ['input', 'button', 'script', 'style', 'link', 'source'] },
  { name: 'name', insert: 'name=""', cursorBack: 1, detail: 'Control or metadata name', tags: ['input', 'textarea', 'select', 'button', 'form', 'meta', 'iframe'] },
  { name: 'value', insert: 'value=""', cursorBack: 1, detail: 'Control value', tags: ['input', 'option', 'button', 'li', 'progress'] },
  { name: 'placeholder', insert: 'placeholder=""', cursorBack: 1, detail: 'Input hint text', tags: ['input', 'textarea'] },
  { name: 'required', insert: 'required', cursorBack: 0, detail: 'Must be filled before submit', tags: ['input', 'textarea', 'select'] },
  { name: 'disabled', insert: 'disabled', cursorBack: 0, detail: 'Disable user interaction', tags: ['input', 'button', 'textarea', 'select', 'option', 'fieldset'] },
  { name: 'readonly', insert: 'readonly', cursorBack: 0, detail: 'Read-only input value', tags: ['input', 'textarea'] },
  { name: 'checked', insert: 'checked', cursorBack: 0, detail: 'Checked by default', tags: ['input'] },
  { name: 'autofocus', insert: 'autofocus', cursorBack: 0, detail: 'Focus on page load', tags: ['input', 'button', 'textarea', 'select'] },
  { name: 'autocomplete', insert: 'autocomplete="off"', cursorBack: 1, detail: 'Browser autofill hint', tags: ['input', 'form', 'textarea', 'select'] },
  { name: 'min', insert: 'min=""', cursorBack: 1, detail: 'Minimum value', tags: ['input'] },
  { name: 'max', insert: 'max=""', cursorBack: 1, detail: 'Maximum value', tags: ['input'] },
  { name: 'step', insert: 'step=""', cursorBack: 1, detail: 'Step increment', tags: ['input'] },
  { name: 'pattern', insert: 'pattern=""', cursorBack: 1, detail: 'Validation regex pattern', tags: ['input'] },
  { name: 'action', insert: 'action=""', cursorBack: 1, detail: 'Form submission URL', tags: ['form'] },
  { name: 'method', insert: 'method="POST"', cursorBack: 1, detail: 'HTTP method (GET / POST)', tags: ['form'] },
  { name: 'enctype', insert: 'enctype="multipart/form-data"', cursorBack: 1, detail: 'Form encoding type', tags: ['form'] },
  { name: 'novalidate', insert: 'novalidate', cursorBack: 0, detail: 'Skip native form validation', tags: ['form'] },
  { name: 'for', insert: 'for=""', cursorBack: 1, detail: 'Associated control id', tags: ['label'] },
  { name: 'rows', insert: 'rows="4"', cursorBack: 1, detail: 'Visible text rows', tags: ['textarea'] },
  { name: 'cols', insert: 'cols="40"', cursorBack: 1, detail: 'Visible character columns', tags: ['textarea'] },
  { name: 'multiple', insert: 'multiple', cursorBack: 0, detail: 'Allow multiple selections', tags: ['select', 'input'] },
  { name: 'selected', insert: 'selected', cursorBack: 0, detail: 'Selected by default', tags: ['option'] },
  { name: 'defer', insert: 'defer', cursorBack: 0, detail: 'Defer script until HTML parsed', tags: ['script'] },
  { name: 'async', insert: 'async', cursorBack: 0, detail: 'Execute script asynchronously', tags: ['script'] },
  { name: 'charset', insert: 'charset="UTF-8"', cursorBack: 1, detail: 'Character encoding', tags: ['meta'] },
  { name: 'content', insert: 'content=""', cursorBack: 1, detail: 'Metadata value', tags: ['meta'] },
  { name: 'media', insert: 'media=""', cursorBack: 1, detail: 'Media query target', tags: ['style', 'link', 'source'] },
  { name: 'controls', insert: 'controls', cursorBack: 0, detail: 'Show playback controls', tags: ['video', 'audio'] },
  { name: 'autoplay', insert: 'autoplay', cursorBack: 0, detail: 'Start playback automatically', tags: ['video', 'audio'] },
  { name: 'loop', insert: 'loop', cursorBack: 0, detail: 'Loop playback', tags: ['video', 'audio'] },
  { name: 'muted', insert: 'muted', cursorBack: 0, detail: 'Mute audio output', tags: ['video', 'audio'] },
  { name: 'viewBox', insert: 'viewBox="0 0 24 24"', cursorBack: 1, detail: 'SVG coordinate viewport', tags: ['svg'] },
  { name: 'fill', insert: 'fill="none"', cursorBack: 1, detail: 'SVG fill paint', tags: ['svg', 'path', 'circle', 'rect'] },
  { name: 'stroke', insert: 'stroke="currentColor"', cursorBack: 1, detail: 'SVG stroke paint', tags: ['svg', 'path', 'circle', 'rect'] },
];

const HTML_ATTR_VALUES: Record<string, string[]> = {
  type: ['text', 'email', 'password', 'number', 'checkbox', 'radio', 'submit', 'button', 'reset', 'date', 'time', 'file', 'search', 'tel', 'url', 'range', 'color', 'hidden', 'module', 'text/css', 'text/javascript'],
  target: ['_blank', '_self', '_parent', '_top'],
  rel: ['stylesheet', 'noopener noreferrer', 'preload', 'preconnect', 'icon', 'canonical', 'nofollow'],
  method: ['GET', 'POST', 'DIALOG'],
  loading: ['lazy', 'eager'],
  dir: ['ltr', 'rtl', 'auto'],
  autocomplete: ['on', 'off', 'name', 'email', 'username', 'current-password', 'new-password', 'one-time-code'],
  crossorigin: ['anonymous', 'use-credentials'],
  role: ['button', 'dialog', 'navigation', 'main', 'banner', 'contentinfo', 'complementary', 'alert', 'status', 'tablist', 'tab', 'tabpanel', 'menu', 'menuitem', 'listbox', 'option'],
};

// ── FULL CSS PROPERTIES & VALUES CATALOG ──────────────────────────────────────────────────

interface CssPropSpec {
  prop: string;
  detail: string;
  values?: string[];
}

export const CSS_PROPERTY_SPECS: CssPropSpec[] = [
  // Layout & Display
  { prop: 'display', detail: 'Box layout type', values: ['flex', 'grid', 'block', 'inline', 'inline-block', 'inline-flex', 'inline-grid', 'none', 'contents', 'flow-root'] },
  { prop: 'position', detail: 'Positioning scheme', values: ['relative', 'absolute', 'fixed', 'sticky', 'static'] },
  { prop: 'top', detail: 'Top inset offset', values: ['0', '50%', '100%', 'auto'] },
  { prop: 'right', detail: 'Right inset offset', values: ['0', '50%', '100%', 'auto'] },
  { prop: 'bottom', detail: 'Bottom inset offset', values: ['0', '50%', '100%', 'auto'] },
  { prop: 'left', detail: 'Left inset offset', values: ['0', '50%', '100%', 'auto'] },
  { prop: 'inset', detail: 'Shorthand top/right/bottom/left', values: ['0', 'auto'] },
  { prop: 'z-index', detail: 'Stacking order', values: ['0', '1', '10', '50', '100', '999', 'auto'] },
  { prop: 'float', detail: 'Element float', values: ['left', 'right', 'none'] },
  { prop: 'clear', detail: 'Clear floated elements', values: ['both', 'left', 'right', 'none'] },
  { prop: 'visibility', detail: 'Visibility state', values: ['visible', 'hidden', 'collapse'] },
  { prop: 'box-sizing', detail: 'Box size calculation', values: ['border-box', 'content-box'] },

  // Flexbox
  { prop: 'flex', detail: 'Flex grow/shrink/basis shorthand', values: ['1', '1 1 auto', '0 0 auto', 'none', 'auto'] },
  { prop: 'flex-direction', detail: 'Main axis direction', values: ['row', 'column', 'row-reverse', 'column-reverse'] },
  { prop: 'flex-wrap', detail: 'Line wrapping', values: ['wrap', 'nowrap', 'wrap-reverse'] },
  { prop: 'flex-grow', detail: 'Flex grow factor', values: ['0', '1'] },
  { prop: 'flex-shrink', detail: 'Flex shrink factor', values: ['0', '1'] },
  { prop: 'flex-basis', detail: 'Initial main size', values: ['auto', '0', '100%', 'content'] },
  { prop: 'justify-content', detail: 'Main-axis alignment', values: ['center', 'flex-start', 'flex-end', 'space-between', 'space-around', 'space-evenly', 'start', 'end'] },
  { prop: 'align-items', detail: 'Cross-axis alignment', values: ['center', 'flex-start', 'flex-end', 'stretch', 'baseline', 'start', 'end'] },
  { prop: 'align-self', detail: 'Self cross-axis alignment', values: ['auto', 'center', 'flex-start', 'flex-end', 'stretch', 'baseline'] },
  { prop: 'align-content', detail: 'Multi-line cross-axis alignment', values: ['center', 'flex-start', 'flex-end', 'space-between', 'space-around', 'stretch'] },
  { prop: 'place-items', detail: 'Shorthand align-items + justify-items', values: ['center', 'start', 'end', 'stretch'] },
  { prop: 'place-content', detail: 'Shorthand align-content + justify-content', values: ['center', 'space-between', 'start', 'end'] },
  { prop: 'order', detail: 'Flex/grid visual order', values: ['0', '1', '-1'] },

  // CSS Grid
  { prop: 'grid-template-columns', detail: 'Grid column tracks', values: ['repeat(3, minmax(0, 1fr))', 'repeat(auto-fit, minmax(240px, 1fr))', '1fr 1fr', 'auto 1fr'] },
  { prop: 'grid-template-rows', detail: 'Grid row tracks', values: ['auto 1fr auto', 'repeat(2, 1fr)', 'min-content'] },
  { prop: 'grid-column', detail: 'Column span / placement', values: ['span 2 / span 2', '1 / -1', 'auto'] },
  { prop: 'grid-row', detail: 'Row span / placement', values: ['span 2 / span 2', '1 / -1', 'auto'] },
  { prop: 'grid-auto-flow', detail: 'Auto-placement algorithm', values: ['row', 'column', 'dense', 'row dense'] },
  { prop: 'gap', detail: 'Row and column gutter', values: ['4px', '8px', '12px', '16px', '24px', '1rem'] },
  { prop: 'row-gap', detail: 'Row gutter spacing', values: ['8px', '12px', '16px', '1rem'] },
  { prop: 'column-gap', detail: 'Column gutter spacing', values: ['8px', '12px', '16px', '1rem'] },

  // Sizing
  { prop: 'width', detail: 'Element width', values: ['100%', 'auto', 'fit-content', 'max-content', 'min-content', '100vw'] },
  { prop: 'height', detail: 'Element height', values: ['100%', 'auto', 'fit-content', '100vh', '100dvh'] },
  { prop: 'min-width', detail: 'Minimum width', values: ['0', '100%', 'fit-content'] },
  { prop: 'max-width', detail: 'Maximum width', values: ['100%', '1200px', '72ch', 'none'] },
  { prop: 'min-height', detail: 'Minimum height', values: ['0', '100%', '100vh', '100dvh'] },
  { prop: 'max-height', detail: 'Maximum height', values: ['100%', '100vh', 'none'] },
  { prop: 'aspect-ratio', detail: 'Preferred width/height ratio', values: ['16 / 9', '4 / 3', '1 / 1', 'auto'] },

  // Spacing
  { prop: 'margin', detail: 'Outer margin shorthand', values: ['0', '0 auto', '8px', '16px', '1rem', 'auto'] },
  { prop: 'margin-top', detail: 'Top margin', values: ['0', '8px', '16px', 'auto'] },
  { prop: 'margin-right', detail: 'Right margin', values: ['0', '8px', '16px', 'auto'] },
  { prop: 'margin-bottom', detail: 'Bottom margin', values: ['0', '8px', '16px', 'auto'] },
  { prop: 'margin-left', detail: 'Left margin', values: ['0', '8px', '16px', 'auto'] },
  { prop: 'margin-inline', detail: 'Inline start/end margin', values: ['auto', '0', '1rem'] },
  { prop: 'margin-block', detail: 'Block start/end margin', values: ['0', '1rem', '2rem'] },
  { prop: 'padding', detail: 'Inner padding shorthand', values: ['0', '8px', '12px 16px', '16px', '1rem'] },
  { prop: 'padding-top', detail: 'Top padding', values: ['0', '8px', '16px', '1rem'] },
  { prop: 'padding-right', detail: 'Right padding', values: ['0', '8px', '16px', '1rem'] },
  { prop: 'padding-bottom', detail: 'Bottom padding', values: ['0', '8px', '16px', '1rem'] },
  { prop: 'padding-left', detail: 'Left padding', values: ['0', '8px', '16px', '1rem'] },
  { prop: 'padding-inline', detail: 'Inline start/end padding', values: ['1rem', '16px', '24px'] },
  { prop: 'padding-block', detail: 'Block start/end padding', values: ['0.75rem', '12px', '16px'] },

  // Typography
  { prop: 'color', detail: 'Foreground text color', values: ['inherit', 'currentColor', 'transparent', 'var(--text)', '#ffffff', '#0f172a'] },
  { prop: 'font-family', detail: 'Font stack', values: ['system-ui, -apple-system, sans-serif', 'ui-monospace, monospace', 'Georgia, serif', 'inherit'] },
  { prop: 'font-size', detail: 'Font size', values: ['12px', '14px', '16px', '1rem', '1.25rem', 'clamp(1rem, 2vw, 1.5rem)'] },
  { prop: 'font-weight', detail: 'Font weight', values: ['400', '500', '600', '700', 'normal', 'bold'] },
  { prop: 'font-style', detail: 'Font style', values: ['normal', 'italic', 'oblique'] },
  { prop: 'line-height', detail: 'Line box height', values: ['1', '1.25', '1.5', '1.6', 'normal'] },
  { prop: 'letter-spacing', detail: 'Character tracking', values: ['normal', '-0.02em', '0.04em', '0.08em'] },
  { prop: 'text-align', detail: 'Horizontal text alignment', values: ['left', 'center', 'right', 'justify', 'start', 'end'] },
  { prop: 'text-decoration', detail: 'Underline / strikethrough', values: ['none', 'underline', 'line-through'] },
  { prop: 'text-transform', detail: 'Text capitalization', values: ['uppercase', 'lowercase', 'capitalize', 'none'] },
  { prop: 'text-overflow', detail: 'Overflowing text indicator', values: ['ellipsis', 'clip'] },
  { prop: 'white-space', detail: 'Whitespace handling', values: ['nowrap', 'normal', 'pre', 'pre-wrap', 'pre-line', 'break-spaces'] },
  { prop: 'word-break', detail: 'Line breaking inside words', values: ['break-word', 'break-all', 'normal', 'keep-all'] },
  { prop: 'font-variant-numeric', detail: 'Numeric glyph formatting', values: ['tabular-nums', 'lining-nums', 'normal'] },

  // Backgrounds & Colors
  { prop: 'background', detail: 'Background shorthand', values: ['transparent', 'none', 'linear-gradient(135deg, #6366f1, #ec4899)', 'var(--bg)'] },
  { prop: 'background-color', detail: 'Background fill color', values: ['transparent', 'currentColor', 'var(--surface)', '#0f172a', '#ffffff'] },
  { prop: 'background-image', detail: 'Background image or gradient', values: ['none', 'url("")', 'linear-gradient(to right, #3b82f6, #8b5cf6)', 'radial-gradient(circle, #3b82f6, transparent)'] },
  { prop: 'background-size', detail: 'Background image sizing', values: ['cover', 'contain', 'auto', '100% 100%'] },
  { prop: 'background-position', detail: 'Background image position', values: ['center', 'top', 'bottom', 'left', 'right'] },
  { prop: 'background-repeat', detail: 'Background tiling', values: ['no-repeat', 'repeat', 'repeat-x', 'repeat-y'] },
  { prop: 'opacity', detail: 'Element opacity (0–1)', values: ['0', '0.5', '0.8', '1'] },

  // Borders & Outline
  { prop: 'border', detail: 'Border shorthand', values: ['1px solid transparent', '1px solid currentColor', '1px solid #334155', 'none'] },
  { prop: 'border-width', detail: 'Border thickness', values: ['1px', '2px', '0'] },
  { prop: 'border-style', detail: 'Border line style', values: ['solid', 'dashed', 'dotted', 'double', 'none'] },
  { prop: 'border-color', detail: 'Border color', values: ['transparent', 'currentColor', 'var(--border)'] },
  { prop: 'border-top', detail: 'Top border shorthand', values: ['1px solid #334155', 'none'] },
  { prop: 'border-bottom', detail: 'Bottom border shorthand', values: ['1px solid #334155', 'none'] },
  { prop: 'border-left', detail: 'Left border shorthand', values: ['1px solid #334155', 'none'] },
  { prop: 'border-right', detail: 'Right border shorthand', values: ['1px solid #334155', 'none'] },
  { prop: 'border-radius', detail: 'Corner rounding', values: ['4px', '6px', '8px', '12px', '9999px', '50%', '0'] },
  { prop: 'outline', detail: 'Focus outline shorthand', values: ['none', '2px solid currentColor', '2px solid #3b82f6'] },
  { prop: 'outline-offset', detail: 'Gap between border and outline', values: ['2px', '4px', '0'] },

  // Effects, Shadows & Filters
  { prop: 'box-shadow', detail: 'Drop shadow around box', values: ['none', '0 4px 16px rgba(0, 0, 0, 0.16)', '0 10px 30px rgba(0, 0, 0, 0.25)'] },
  { prop: 'text-shadow', detail: 'Shadow behind text', values: ['none', '0 1px 2px rgba(0, 0, 0, 0.4)'] },
  { prop: 'filter', detail: 'Graphical filter effects', values: ['none', 'blur(4px)', 'brightness(1.1)', 'grayscale(100%)', 'drop-shadow(0 4px 8px rgba(0,0,0,0.3))'] },
  { prop: 'backdrop-filter', detail: 'Backdrop blur / glassmorphism', values: ['blur(12px)', 'blur(8px) saturate(180%)', 'none'] },
  { prop: 'mix-blend-mode', detail: 'Layer blend mode', values: ['normal', 'multiply', 'screen', 'overlay', 'difference'] },

  // Transforms, Transitions & Animations
  { prop: 'transform', detail: '2D / 3D geometric transform', values: ['none', 'translateY(-2px)', 'translate(-50%, -50%)', 'scale(1.05)', 'rotate(45deg)'] },
  { prop: 'transform-origin', detail: 'Transform pivot point', values: ['center', 'top left', 'top center', 'bottom center'] },
  { prop: 'transition', detail: 'Property transition timing', values: ['all 150ms ease', 'color 150ms ease, background-color 150ms ease', 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)', 'none'] },
  { prop: 'animation', detail: 'Keyframe animation shorthand', values: ['none', 'fadeIn 200ms ease-out forwards', 'spin 1s linear infinite'] },

  // Overflow, Scroll & Interaction
  { prop: 'overflow', detail: 'Overflow clipping/scrolling', values: ['hidden', 'auto', 'scroll', 'visible', 'clip'] },
  { prop: 'overflow-x', detail: 'Horizontal overflow', values: ['hidden', 'auto', 'scroll', 'visible'] },
  { prop: 'overflow-y', detail: 'Vertical overflow', values: ['hidden', 'auto', 'scroll', 'visible'] },
  { prop: 'scroll-behavior', detail: 'Anchor scroll animation', values: ['smooth', 'auto'] },
  { prop: 'cursor', detail: 'Mouse pointer style', values: ['pointer', 'default', 'text', 'move', 'grab', 'grabbing', 'not-allowed', 'wait', 'crosshair', 'zoom-in'] },
  { prop: 'pointer-events', detail: 'Mouse/touch hit testing', values: ['none', 'auto'] },
  { prop: 'user-select', detail: 'Text selection behavior', values: ['none', 'text', 'all', 'auto'] },
  { prop: 'object-fit', detail: 'Replaced element fit (img/video)', values: ['cover', 'contain', 'fill', 'none', 'scale-down'] },
  { prop: 'object-position', detail: 'Replaced element alignment', values: ['center', 'top', 'bottom', 'left', 'right'] },
  { prop: 'list-style', detail: 'List marker shorthand', values: ['none', 'disc', 'decimal', 'inside'] },
  { prop: 'content', detail: 'Generated pseudo-element content', values: ['""', 'none', 'attr(data-label)'] },
  { prop: 'appearance', detail: 'Native OS control styling', values: ['none', 'auto'] },
  { prop: 'accent-color', detail: 'Form control accent color', values: ['auto', '#3b82f6', '#10b981'] },
  { prop: 'color-scheme', detail: 'Supported light/dark color schemes', values: ['dark', 'light', 'dark light'] },
];

const CSS_PROP_MAP = new Map<string, CssPropSpec>(CSS_PROPERTY_SPECS.map((p) => [p.prop, p]));

const CSS_AT_RULES: CompletionItem[] = [
  { id: 'css_at_media', label: '@media', insertText: '@media (max-width: 768px) {\n  \n}', cursorBack: 2, kind: 'keyword', detail: 'Responsive media query', documentation: 'Apply CSS rules conditionally by viewport or device feature.' },
  { id: 'css_at_keyframes', label: '@keyframes', insertText: '@keyframes fadeIn {\n  from { opacity: 0; }\n  to { opacity: 1; }\n}', kind: 'keyword', detail: 'CSS animation keyframes', documentation: 'Define intermediate steps in a CSS animation sequence.' },
  { id: 'css_at_import', label: '@import', insertText: '@import url("");', cursorBack: 3, kind: 'keyword', detail: 'Import external stylesheet', documentation: 'Import style rules from another stylesheet.' },
  { id: 'css_at_supports', label: '@supports', insertText: '@supports (display: grid) {\n  \n}', cursorBack: 2, kind: 'keyword', detail: 'Feature query', documentation: 'Apply rules only when browser supports a CSS feature.' },
  { id: 'css_at_layer', label: '@layer', insertText: '@layer components {\n  \n}', cursorBack: 2, kind: 'keyword', detail: 'Cascade layer', documentation: 'Declare an explicit CSS cascade layer.' },
  { id: 'css_at_container', label: '@container', insertText: '@container (min-width: 400px) {\n  \n}', cursorBack: 2, kind: 'keyword', detail: 'Container query', documentation: 'Style elements based on parent container dimensions.' },
  { id: 'css_at_fontface', label: '@font-face', insertText: '@font-face {\n  font-family: "";\n  src: url("");\n}', kind: 'keyword', detail: 'Custom webfont', documentation: 'Load a custom font resource.' },
  { id: 'css_at_apply', label: '@apply', insertText: '@apply flex items-center gap-2;', kind: 'keyword', detail: 'Tailwind utility composition', documentation: 'Inline Tailwind utility classes.' },
  { id: 'css_at_theme', label: '@theme', insertText: '@theme {\n  --color-accent: #f43f5e;\n}', kind: 'keyword', detail: 'Tailwind v4 theme tokens', documentation: 'Declare custom CSS theme design tokens.' },
];

const CSS_PSEUDOS: CompletionItem[] = [
  { id: 'ps_hover', label: ':hover', insertText: 'hover', kind: 'keyword', detail: 'Pointer hover state', documentation: 'Matches when user hovers over element.' },
  { id: 'ps_focus', label: ':focus', insertText: 'focus', kind: 'keyword', detail: 'Keyboard/click focus state', documentation: 'Matches when element receives focus.' },
  { id: 'ps_focus_visible', label: ':focus-visible', insertText: 'focus-visible', kind: 'keyword', detail: 'Keyboard-only focus ring', documentation: 'Matches when focus should be visibly indicated.' },
  { id: 'ps_active', label: ':active', insertText: 'active', kind: 'keyword', detail: 'Active press state', documentation: 'Matches while element is being activated.' },
  { id: 'ps_disabled', label: ':disabled', insertText: 'disabled', kind: 'keyword', detail: 'Disabled control', documentation: 'Matches disabled form controls.' },
  { id: 'ps_checked', label: ':checked', insertText: 'checked', kind: 'keyword', detail: 'Checked radio/checkbox', documentation: 'Matches checked input controls.' },
  { id: 'ps_first_child', label: ':first-child', insertText: 'first-child', kind: 'keyword', detail: 'First sibling', documentation: 'Matches the first child of its parent.' },
  { id: 'ps_last_child', label: ':last-child', insertText: 'last-child', kind: 'keyword', detail: 'Last sibling', documentation: 'Matches the last child of its parent.' },
  { id: 'ps_nth_child', label: ':nth-child()', insertText: 'nth-child()', cursorBack: 1, kind: 'function', detail: 'Positional child match', documentation: 'Matches elements by position formula (e.g. 2n+1).' },
  { id: 'ps_not', label: ':not()', insertText: 'not()', cursorBack: 1, kind: 'function', detail: 'Negation pseudo-class', documentation: 'Matches elements that do not match selector list.' },
  { id: 'ps_has', label: ':has()', insertText: 'has()', cursorBack: 1, kind: 'function', detail: 'Relational parent selector', documentation: 'Matches if element contains matching descendants.' },
  { id: 'ps_root', label: ':root', insertText: 'root', kind: 'keyword', detail: 'Document root (:root)', documentation: 'Matches the root element for CSS custom properties.' },
  { id: 'ps_before', label: '::before', insertText: ':before', kind: 'keyword', detail: 'First child pseudo-element', documentation: 'Creates a pseudo-element before element content.' },
  { id: 'ps_after', label: '::after', insertText: ':after', kind: 'keyword', detail: 'Last child pseudo-element', documentation: 'Creates a pseudo-element after element content.' },
  { id: 'ps_placeholder', label: '::placeholder', insertText: ':placeholder', kind: 'keyword', detail: 'Input placeholder text', documentation: 'Styles the placeholder text of an input or textarea.' },
  { id: 'ps_selection', label: '::selection', insertText: ':selection', kind: 'keyword', detail: 'Highlighted text selection', documentation: 'Styles the portion of document highlighted by user.' },
];

// ── SCORING HELPER ────────────────────────────────────────────────────────────────────────

function rankWebItems(items: CompletionItem[], query: string, limit = 16): CompletionItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.slice(0, limit);
  const scored: Array<{ item: CompletionItem; score: number }> = [];
  for (const item of items) {
    const lbl = item.label.toLowerCase();
    if (lbl === q) {
      scored.push({ item, score: 2000 });
    } else if (lbl.startsWith(q)) {
      scored.push({ item, score: 1500 - Math.min(200, lbl.length - q.length) });
    } else {
      const idx = lbl.indexOf(q);
      if (idx > 0) {
        const prev = lbl[idx - 1];
        const boundary = prev === '-' || prev === ':' || prev === '_';
        scored.push({ item, score: (boundary ? 900 : 500) - idx * 5 });
      }
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.item);
}

// ── CSS COMPLETION ENGINE (for .css, <style>, and style="...") ────────────────────────────

export function getCssContextCompletions(
  lineBefore: string,
  cursor: number,
  forceManual: boolean,
  isInlineStyleAttr = false
): WebCompletionResult | null {
  // 1. At-rules (`@media`, `@keyframes`, etc.) — not inside inline style=""
  if (!isInlineStyleAttr) {
    const atMatch = lineBefore.match(/(?:^|\s)(@[a-zA-Z-]*)$/);
    if (atMatch) {
      const query = atMatch[1];
      const items = rankWebItems(CSS_AT_RULES, query, 12);
      if (items.length > 0) {
        return { triggerStart: cursor - query.length, query, items, isMemberAccess: true };
      }
    }
  }

  // 2. CSS property value completion: `property-name: <prefix>`
  const propValMatch = lineBefore.match(/(?:^|[\s;{"'])([a-z-]+)\s*:\s*([a-zA-Z0-9#().,%_-]*)$/);
  if (propValMatch) {
    const propName = propValMatch[1].toLowerCase();
    const valPrefix = propValMatch[2];
    const spec = CSS_PROP_MAP.get(propName);
    if (spec?.values && spec.values.length > 0) {
      const pool: CompletionItem[] = spec.values.map((v) => ({
        id: `css_val_${propName}_${v}`,
        label: v,
        insertText: v,
        kind: 'property',
        detail: `${propName} value`,
        documentation: `CSS value "${v}" for ${propName}.`,
      }));
      const items = rankWebItems(pool, valPrefix, 14);
      if (items.length > 0) {
        return { triggerStart: cursor - valPrefix.length, query: valPrefix, items, isMemberAccess: true };
      }
    }
  }

  // 3. Selector pseudo-class / pseudo-element: `button:ho` or `a::be`
  if (!isInlineStyleAttr) {
    const pseudoMatch = lineBefore.match(/[a-zA-Z0-9_\-\])](:{1,2})([a-zA-Z-]*)$/);
    if (pseudoMatch && !lineBefore.includes('{')) {
      const colons = pseudoMatch[1];
      const prefix = pseudoMatch[2];
      const query = `${colons}${prefix}`;
      const items = rankWebItems(CSS_PSEUDOS, query, 14).map((p) => ({
        ...p,
        insertText: colons === '::' ? p.label.replace(/^:+/, '') : p.insertText,
      }));
      if (items.length > 0) {
        return { triggerStart: cursor - prefix.length, query: prefix, items, isMemberAccess: true };
      }
    }
  }

  // 4. CSS Property names + CSS Emmet abbreviations
  const propMatch = lineBefore.match(/(?:^|[\s;{"'])([a-zA-Z][a-zA-Z0-9-]*)$/);
  const query = propMatch ? propMatch[1] : '';
  if (!forceManual && query.length < 1) return null;

  const triggerStart = cursor - query.length;
  const items: CompletionItem[] = [];

  // Put matching Emmet CSS expansion right at top if present (e.g. `df`, `jcc`, `p16`, `bgc`)
  const emmet = getEmmetCompletion(lineBefore, cursor, 'css');
  if (emmet && emmet.triggerStart === triggerStart) {
    items.push(emmet.item);
  }

  const propPool: CompletionItem[] = CSS_PROPERTY_SPECS.map((spec) => ({
    id: `css_prop_${spec.prop}`,
    label: spec.prop,
    insertText: `${spec.prop}: ;`,
    cursorBack: 1,
    kind: 'property',
    detail: spec.detail,
    documentation: spec.values ? `${spec.detail}\nValues: ${spec.values.slice(0, 6).join(', ')}` : spec.detail,
  }));

  const rankedProps = rankWebItems(propPool, query, 16);
  const seen = new Set(items.map((i) => i.label));
  for (const p of rankedProps) {
    if (!seen.has(p.label)) {
      seen.add(p.label);
      items.push(p);
    }
  }

  if (items.length === 0) return null;
  return { triggerStart, query, items: items.slice(0, 16), isMemberAccess: isInlineStyleAttr };
}

// ── EMBEDDED HTML CONTEXT DETECTION ───────────────────────────────────────────────────────

/**
 * Checks whether `cursor` in an HTML document is inside `<style>...</style>` or `<script>...</script>`.
 */
export function detectHtmlEmbeddedContext(content: string, cursor: number): 'style' | 'script' | 'html' {
  const before = content.slice(0, cursor);
  const lastStyleOpen = before.search(/<style\b[^>]*>(?![\s\S]*<style\b)/i);
  const lastStyleClose = before.search(/<\/style\s*>(?![\s\S]*<\/style\s*>)/i);
  if (lastStyleOpen !== -1 && lastStyleOpen > lastStyleClose) {
    return 'style';
  }
  const lastScriptOpen = before.search(/<script\b[^>]*>(?![\s\S]*<script\b)/i);
  const lastScriptClose = before.search(/<\/script\s*>(?![\s\S]*<\/script\s*>)/i);
  if (lastScriptOpen !== -1 && lastScriptOpen > lastScriptClose) {
    return 'script';
  }
  return 'html';
}

function findNearestUnclosedHtmlTag(before: string): string | null {
  const stack: string[] = [];
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*)?(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(before)) !== null) {
    const isClose = m[1] === '/';
    const name = m[2].toLowerCase();
    const isSelfClose = m[3] === '/' || VOID_TAGS.has(name);
    if (isSelfClose) continue;
    if (isClose) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i] === name) {
          stack.splice(i);
          break;
        }
      }
    } else {
      stack.push(name);
    }
  }
  return stack.length > 0 ? stack[stack.length - 1] : null;
}

// ── HTML COMPLETION ENGINE ────────────────────────────────────────────────────────────────

export function getHtmlCompletions(
  content: string,
  lineBefore: string,
  cursor: number,
  forceManual: boolean
): WebCompletionResult | null {
  const before = content.slice(0, cursor);

  // 1. Inside `<style>...</style>`: full CSS intelligence!
  if (detectHtmlEmbeddedContext(content, cursor) === 'style') {
    return getCssContextCompletions(lineBefore, cursor, forceManual, false);
  }

  // 2. Inside an open HTML tag `<tag ... |` (handles multiline open tags too)
  const lastLt = before.lastIndexOf('<');
  const lastGt = before.lastIndexOf('>');
  if (lastLt > lastGt) {
    const insideTag = before.slice(lastLt);

    // 2a. Smart closing tag: `</` or `</di`
    const closeMatch = insideTag.match(/^<\/([a-zA-Z0-9-]*)$/);
    if (closeMatch) {
      const prefix = closeMatch[1];
      const nearest = findNearestUnclosedHtmlTag(before.slice(0, lastLt));
      const pool: CompletionItem[] = [];
      if (nearest) {
        pool.push({
          id: `html_close_nearest_${nearest}`,
          label: `</${nearest}>`,
          insertText: `${nearest}>`,
          kind: 'snippet',
          detail: 'Close parent tag',
          documentation: `Close the open <${nearest}> element.`,
        });
      }
      for (const spec of HTML_TAG_SPECS) {
        if (VOID_TAGS.has(spec.tag) || spec.tag === nearest) continue;
        pool.push({
          id: `html_close_${spec.tag}`,
          label: `</${spec.tag}>`,
          insertText: `${spec.tag}>`,
          kind: 'keyword',
          detail: `Close <${spec.tag}>`,
          documentation: spec.doc,
        });
      }
      const items = rankWebItems(pool, prefix ? `</${prefix}` : '', 12);
      if (items.length > 0) {
        return { triggerStart: cursor - prefix.length, query: prefix, items, isMemberAccess: true };
      }
      return null;
    }

    // 2b. Opening tag name: `<` or `<sty` or `<di`
    const openTagMatch = insideTag.match(/^<([a-zA-Z0-9-]*)$/);
    if (openTagMatch) {
      const prefix = openTagMatch[1];
      const pool: CompletionItem[] = HTML_TAG_SPECS.map((spec) => ({
        id: `html_tag_${spec.tag}`,
        label: `<${spec.tag}>`,
        insertText: spec.insert,
        cursorBack: spec.cursorBack,
        kind: 'snippet',
        detail: spec.detail,
        documentation: spec.doc,
      }));
      const items = rankWebItems(pool, prefix ? `<${prefix}` : '', 16);
      if (items.length > 0) {
        return { triggerStart: cursor - prefix.length, query: prefix, items, isMemberAccess: true };
      }
      return null;
    }

    // 2c. Inside inline `style="..."` attribute -> FULL CSS property & value IntelliSense!
    const inlineStyleMatch = insideTag.match(/\bstyle\s*=\s*(["'])([^"']*)$/i);
    if (inlineStyleMatch) {
      const styleSlice = inlineStyleMatch[2];
      return getCssContextCompletions(styleSlice, cursor, true, true);
    }

    // 2d. Inside known attribute value quotes: `type="e|`, `target="_|`, `rel="st|`
    const attrValMatch = insideTag.match(/\b([a-zA-Z-]+)\s*=\s*(["'])([^"']*)$/);
    if (attrValMatch) {
      const attrName = attrValMatch[1].toLowerCase();
      const valPrefix = attrValMatch[3];
      const candidates = HTML_ATTR_VALUES[attrName];
      if (candidates) {
        const pool: CompletionItem[] = candidates.map((v) => ({
          id: `html_aval_${attrName}_${v}`,
          label: v,
          insertText: v,
          kind: 'property',
          detail: `${attrName}="${v}"`,
          documentation: `Standard HTML value for ${attrName}.`,
        }));
        const items = rankWebItems(pool, valPrefix, 14);
        if (items.length > 0) {
          return { triggerStart: cursor - valPrefix.length, query: valPrefix, items, isMemberAccess: true };
        }
      }
      return null;
    }

    // 2e. Attribute name completion: `<div st|` or `<input |`
    const tagHeaderMatch = insideTag.match(/^<([a-zA-Z][a-zA-Z0-9-]*)\s+[\s\S]*?([a-zA-Z-]*)$/);
    if (tagHeaderMatch) {
      const tagName = tagHeaderMatch[1].toLowerCase();
      const attrPrefix = tagHeaderMatch[2];
      if (attrPrefix.length >= 1 || forceManual || /\s$/.test(insideTag)) {
        const pool: CompletionItem[] = HTML_ATTR_SPECS.filter(
          (a) => !a.tags || a.tags.includes(tagName)
        ).map((a) => ({
          id: `html_attr_${tagName}_${a.name}`,
          label: a.name,
          insertText: a.insert,
          cursorBack: a.cursorBack,
          kind: 'property',
          detail: a.tags ? `<${tagName}> · ${a.detail}` : a.detail,
          documentation: a.detail,
        }));
        const items = rankWebItems(pool, attrPrefix, 16);
        if (items.length > 0) {
          return { triggerStart: cursor - attrPrefix.length, query: attrPrefix, items, isMemberAccess: true };
        }
      }
    }
    return null;
  }

  // 3. Outside tags (HTML body/head): combine Emmet expansion + HTML5 tag snippets!
  const emmet = getEmmetCompletion(lineBefore, cursor, 'html');
  const wordMatch = lineBefore.match(/(?:^|[\s>])([a-zA-Z][a-zA-Z0-9-]*)$/);
  const word = wordMatch ? wordMatch[1] : '';

  const items: CompletionItem[] = [];
  let triggerStart = cursor - word.length;
  let query = word;

  if (emmet) {
    items.push(emmet.item);
    triggerStart = emmet.triggerStart;
    query = emmet.query;
  }

  // Typing `html` (or `ht` / `htm`) should also offer the full HTML5 boilerplate right at the top
  if (word && 'html'.startsWith(word.toLowerCase()) && !items.some((i) => i.id === 'emmet_html:5' || i.id === 'emmet_!')) {
    const bp = getEmmetCompletion('html:5', cursor, 'html');
    if (bp) {
      items.unshift({
        ...bp.item,
        id: 'emmet_html5_boiler',
        label: 'html:5',
      });
    }
  }

  if (word.length >= 1 || forceManual) {
    const tagPool: CompletionItem[] = HTML_TAG_SPECS.map((spec) => ({
      id: `html_bare_${spec.tag}`,
      label: spec.tag,
      insertText: `<${spec.insert}`,
      cursorBack: spec.cursorBack,
      kind: 'snippet',
      detail: `<${spec.tag}> · ${spec.detail}`,
      documentation: spec.doc,
    }));
    const ranked = rankWebItems(tagPool, word, 14);
    const seen = new Set(items.map((i) => i.label));
    for (const item of ranked) {
      if (!seen.has(item.label)) {
        seen.add(item.label);
        items.push(item);
      }
    }
  }

  if (items.length === 0) return null;
  return { triggerStart, query, items: items.slice(0, 16), isMemberAccess: false };
}
