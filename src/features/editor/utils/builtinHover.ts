/**
 * @file src/features/editor/utils/builtinHover.ts
 * @description Instant built-in hover documentation fallback for HTML tags/attributes,
 * CSS properties, and core JS/TS/Python symbols when an external Mason LSP server is not
 * installed or returns empty hover content.
 */
import { CodeLanguage } from '../../../types';

const HTML_TAGS: Record<string, string> = {
  html: 'Root element of an HTML document.',
  head: 'Container for document metadata (<title>, <meta>, <link>, <style>).',
  body: 'Main content container rendered in the browser viewport.',
  title: 'Defines the document title shown in the browser tab or window bar.',
  meta: 'Metadata such as charset, viewport, description, or Open Graph tags.',
  link: 'Links external resources (stylesheets, favicons, preconnect hints).',
  style: 'Embeds inline CSS rules directly inside the HTML document.',
  script: 'Embeds or loads executable JavaScript (use `defer` for non-blocking loads).',
  div: 'Generic block-level container for grouping and styling layout sections.',
  span: 'Generic inline container for styling or scripting text runs.',
  section: 'Standalone thematic grouping of content, typically with a heading.',
  article: 'Self-contained composition (post, card, comment, news item).',
  header: 'Introductory content or navigational header for a page or section.',
  footer: 'Footer for a page or section (metadata, copyright, links).',
  nav: 'Section containing major navigation links.',
  main: 'Dominant primary content unique to the document.',
  aside: 'Complementary content indirectly related to the main content.',
  h1: 'Level 1 section heading (highest importance, usually one per page).',
  h2: 'Level 2 section heading.',
  h3: 'Level 3 subsection heading.',
  h4: 'Level 4 subsection heading.',
  h5: 'Level 5 subsection heading.',
  h6: 'Level 6 subsection heading.',
  p: 'Paragraph of text.',
  a: 'Anchor / hyperlink connecting to another URL, fragment, or resource.',
  img: 'Embeds an image. Always provide a meaningful `alt` attribute.',
  button: 'Interactive button control (use `type="button"` inside forms when non-submit).',
  input: 'Interactive form control whose behavior is set by the `type` attribute.',
  label: 'Caption associated with a form control via `for` or wrapping.',
  form: 'Container for interactive controls submitted to a handler or URL.',
  select: 'Drop-down option selector containing `<option>` elements.',
  option: 'Single selectable item inside a `<select>` or `<datalist>`.',
  textarea: 'Multi-line plain-text editing control.',
  ul: 'Unordered (bulleted) list containing `<li>` items.',
  ol: 'Ordered (numbered) list containing `<li>` items.',
  li: 'List item inside `<ul>`, `<ol>`, or `<menu>`.',
  table: 'Tabular data container with `<thead>`, `<tbody>`, `<tr>`, `<th>`, `<td>`.',
  thead: 'Header row group of a `<table>`.',
  tbody: 'Body row group of a `<table>`.',
  tr: 'Table row containing `<th>` or `<td>` cells.',
  th: 'Table header cell.',
  td: 'Table data cell.',
  canvas: 'Bitmap drawing surface controlled via JavaScript (2D / WebGL).',
  svg: 'Inline Scalable Vector Graphics container.',
  iframe: 'Embeds another HTML document inside a nested browsing context.',
  video: 'Embeds video media playback.',
  audio: 'Embeds audio media playback.',
  br: 'Line break within inline text.',
  hr: 'Thematic break / horizontal divider between paragraphs or sections.',
  code: 'Inline fragment of computer code.',
  pre: 'Preformatted text preserving whitespace and line breaks.',
};

const HTML_ATTRS: Record<string, string> = {
  id: 'Unique document-wide identifier used by CSS `#id`, labels, and JS queries.',
  class: 'Space-separated list of CSS class names for styling and DOM selection.',
  style: 'Inline CSS declarations applied directly to this element.',
  href: 'Destination URL or `#fragment` for `<a>` and `<link>` elements.',
  src: 'Source URL for `<img>`, `<script>`, `<iframe>`, `<audio>`, or `<video>`.',
  alt: 'Alternative text description for images (accessibility & fallback).',
  type: 'Control/resource type (e.g. `button`, `submit`, `text`, `module`, `text/css`).',
  value: 'Current or submitted value of an input/button/option element.',
  name: 'Field name submitted with form data or used to identify `<meta>` entries.',
  placeholder: 'Hint text displayed inside an empty `<input>` or `<textarea>`.',
  rel: 'Relationship between current document and linked resource (e.g. `stylesheet`, `noopener`).',
  target: 'Where to open a linked URL (`_blank`, `_self`, `_parent`, `_top`).',
  charset: 'Character encoding declaration for the document (typically `UTF-8`).',
  content: 'Value associated with a `<meta>` `name` or `http-equiv` attribute.',
  defer: 'Downloads `<script>` in parallel and executes after HTML parsing finishes.',
  async: 'Downloads and executes `<script>` asynchronously as soon as ready.',
  disabled: 'Disables interaction and excludes the control from form submission.',
  readonly: 'Prevents user edits while keeping the control focusable and submittable.',
  required: 'Requires a non-empty value before the enclosing `<form>` can submit.',
  for: 'Links a `<label>` to the form control matching this `id`.',
  title: 'Advisory tooltip text shown by browsers on hover.',
  role: 'ARIA semantic role describing an element to assistive technologies.',
};

const CSS_PROPS: Record<string, string> = {
  display: 'Sets inner/outer display type (`block`, `inline`, `flex`, `grid`, `none`).',
  position: 'Positioning scheme (`static`, `relative`, `absolute`, `fixed`, `sticky`).',
  color: 'Foreground text color of an element.',
  background: 'Shorthand for background color, image, size, repeat, and position.',
  'background-color': 'Solid background fill color.',
  padding: 'Inner spacing between content and border.',
  margin: 'Outer spacing around the element border.',
  border: 'Shorthand for border width, style, and color.',
  'border-radius': 'Rounds the outer corners of an element box.',
  width: 'Horizontal size of the element box.',
  height: 'Vertical size of the element box.',
  'max-width': 'Maximum horizontal size constraint.',
  'min-height': 'Minimum vertical size constraint.',
  flex: 'Shorthand for `flex-grow`, `flex-shrink`, and `flex-basis`.',
  'flex-direction': 'Main axis orientation inside a flex container (`row`, `column`).',
  'justify-content': 'Aligns items along the main axis (`center`, `space-between`, etc.).',
  'align-items': 'Aligns items along the cross axis (`center`, `stretch`, `flex-start`).',
  gap: 'Spacing between rows and columns in flex or grid containers.',
  'grid-template-columns': 'Defines column track sizes in a CSS Grid layout.',
  'font-size': 'Text font size (e.g. `14px`, `1rem`).',
  'font-family': 'Prioritized list of font family names for text.',
  'font-weight': 'Stroke weight of text (`400`, `500`, `600`, `700`).',
  'line-height': 'Vertical height of each line box.',
  'text-align': 'Horizontal alignment of inline content.',
  opacity: 'Element transparency from `0` (invisible) to `1` (opaque).',
  overflow: 'How content overflowing the box is handled (`hidden`, `auto`, `scroll`).',
  'z-index': 'Stacking order for positioned elements and flex/grid items.',
  transition: 'Animates property changes smoothly over a duration.',
  transform: 'Applies 2D/3D transforms (`translate`, `scale`, `rotate`).',
  'box-shadow': 'Adds drop or inset shadows around an element box.',
  cursor: 'Mouse cursor shape shown when hovering over the element.',
};

const JS_GLOBALS: Record<string, string> = {
  document: 'DOM `Document` representing the loaded HTML page.',
  window: 'Global browser window object (`addEventListener`, `location`, `localStorage`).',
  console: 'Debugging interface (`log`, `warn`, `error`, `table`, `time`, `group`).',
  fetch: '`fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>`\nPromise-based HTTP client for network requests.',
  querySelector: '`querySelector<E extends Element>(selectors: string): E | null`\nReturns the first element matching a CSS selector.',
  querySelectorAll: '`querySelectorAll<E extends Element>(selectors: string): NodeListOf<E>`\nReturns a static NodeList of all elements matching a CSS selector.',
  addEventListener: '`addEventListener(type: string, listener: EventListener, options?)`\nRegisters an event listener callback on an EventTarget.',
  setTimeout: '`setTimeout(handler: () => void, timeout?: number): number`\nSchedules a one-shot callback after a delay in milliseconds.',
  setInterval: '`setInterval(handler: () => void, timeout?: number): number`\nRepeatedly invokes a callback at a fixed interval in milliseconds.',
  requestAnimationFrame: '`requestAnimationFrame(callback: FrameRequestCallback): number`\nSchedules a callback right before the browser repaints.',
  Promise: '`Promise<T>` — Represents the eventual completion or failure of an async operation (`all`, `allSettled`, `race`, `resolve`).',
  JSON: 'Built-in JSON parser and serializer (`JSON.parse`, `JSON.stringify`).',
  Object: 'Static helpers for plain objects (`keys`, `values`, `entries`, `fromEntries`, `assign`).',
  Array: 'Indexed collection (`isArray`, `from`, `map`, `filter`, `reduce`, `flatMap`).',
  Map: '`Map<K, V>` — Insertion-ordered key-value collection supporting arbitrary key types.',
  Set: '`Set<T>` — Collection of unique values with O(1) membership checks.',
  Math: 'Mathematical constants and functions (`floor`, `ceil`, `round`, `min`, `max`, `hypot`, `clamp`).',
  localStorage: 'Persistent key-value browser storage scoped to the current origin.',
  // React hooks & helpers
  useState: '`useState<S>(initialState: S | (() => S)): [S, Dispatch<SetStateAction<S>>]`\nDeclares reactive local state inside a React function component.',
  useEffect: '`useEffect(effect: EffectCallback, deps?: DependencyList): void`\nSynchronizes a component with external side effects after commit.',
  useMemo: '`useMemo<T>(factory: () => T, deps: DependencyList): T`\nMemoizes an expensive derived computation between renders.',
  useCallback: '`useCallback<T extends Function>(callback: T, deps: DependencyList): T`\nPreserves a stable function reference across re-renders.',
  useRef: '`useRef<T>(initialValue: T): MutableRefObject<T>`\nHolds a mutable value or DOM node reference without triggering re-renders.',
  useDeferredValue: '`useDeferredValue<T>(value: T): T`\nDefers updating a non-urgent UI subtree while keeping typing responsive.',
  useContext: '`useContext<T>(context: Context<T>): T`\nReads and subscribes to the nearest matching React Context provider.',
  // TypeScript utility types
  Partial: '`Partial<T>` — Makes every property in `T` optional.',
  Required: '`Required<T>` — Makes every property in `T` required.',
  Readonly: '`Readonly<T>` — Marks every property in `T` as readonly.',
  ReadonlyArray: '`ReadonlyArray<T>` — Immutable array interface disallowing in-place mutations.',
  Pick: '`Pick<T, K>` — Constructs a type by picking keys `K` from `T`.',
  Omit: '`Omit<T, K>` — Constructs a type from `T` with keys `K` removed.',
  Record: '`Record<K, T>` — Constructs an object map with keys `K` and values `T`.',
  ReturnType: '`ReturnType<T>` — Extracts the return type of function type `T`.',
  Parameters: '`Parameters<T>` — Extracts the parameter tuple type of function type `T`.',
  Awaited: '`Awaited<T>` — Recursively unwraps the resolved value type of a `Promise`.',
};

const PYTHON_BUILTINS: Record<string, string> = {
  print: '`print(*values, sep=" ", end="\\n")` — Writes values to stdout.',
  len: '`len(obj) -> int` — Returns the number of items in a container.',
  range: '`range(stop)` / `range(start, stop, step)` — Immutable integer sequence.',
  enumerate: '`enumerate(iterable, start=0)` — Yields `(index, value)` pairs.',
  zip: '`zip(*iterables)` — Iterates over multiple iterables in parallel.',
  dict: 'Mutable mapping of hashable keys to arbitrary values.',
  list: 'Mutable ordered sequence.',
  tuple: 'Immutable ordered sequence.',
  set: 'Unordered collection of unique hashable elements.',
  isinstance: '`isinstance(obj, classinfo) -> bool` — Checks object type.',
  open: '`open(file, mode="r", encoding=None)` — Opens a file stream.',
  sum: '`sum(iterable, start=0)` — Sums numeric elements.',
  sorted: '`sorted(iterable, key=None, reverse=False)` — Returns a new sorted list.',
};

const RUST_BUILTINS: Record<string, string> = {
  Vec: '`Vec<T>` — Contiguous growable heap-allocated array type.',
  Option: '`enum Option<T> { None, Some(T) }` — Represents an optional value.',
  Result: '`enum Result<T, E> { Ok(T), Err(E) }` — Error-handling return type.',
  String: '`String` — UTF-8 encoded, growable owned string.',
  HashMap: '`std::collections::HashMap<K, V>` — Hash table key-value map.',
  HashSet: '`std::collections::HashSet<T>` — Hash set of unique elements.',
  Arc: '`std::sync::Arc<T>` — Thread-safe reference-counting smart pointer.',
  Mutex: '`std::sync::Mutex<T>` — Mutual exclusion primitive protecting shared data.',
  println: '`println!(fmt, ...)` — Prints formatted text to stdout with a trailing newline.',
  format: '`format!(fmt, ...) -> String` — Creates a formatted owned `String`.',
};

const LUA_BUILTINS: Record<string, string> = {
  mindforge: 'MindForge Lua configuration API (`setup`, `ui`, `editor`, `terminal`, `plugin`, `keymap`, `theme`, `lunaline`).',
  vim: 'Neovim-compatible configuration table (`vim.opt`, `vim.g`, `vim.keymap.set`, `vim.cmd.colorscheme`).',
  require: '`require(modname)` — Loads and caches a Lua module from `.mindforge/lua/`.',
  pcall: '`pcall(fn, ...)` — Calls a function in protected mode, catching runtime errors.',
  ipairs: '`ipairs(t)` — Iterates sequentially over integer array indices `1..#t`.',
  pairs: '`pairs(t)` — Iterates over all key-value pairs in a Lua table.',
};

/**
 * Returns instant hover documentation for HTML tags/attributes, CSS properties,
 * JS/TS/React/Rust/Lua/Python built-ins at `offset`, or `null` if unknown.
 */
export function getBuiltinHoverInfo(
  content: string,
  offset: number,
  language: CodeLanguage
): { text: string; serverId: string } | null {
  if (!content || offset < 0 || offset > content.length) return null;

  // Extract token around cursor (include `-` for CSS props / data-* / aria-*)
  let start = offset;
  let end = offset;
  const isTok = (ch: string | undefined) => Boolean(ch && /[A-Za-z0-9_-]/.test(ch));
  if (!isTok(content[start]) && start > 0 && isTok(content[start - 1])) {
    start--;
    end = start;
  }
  while (start > 0 && isTok(content[start - 1])) start--;
  while (end < content.length && isTok(content[end])) end++;
  if (end <= start) return null;

  const raw = content.slice(start, end);
  const low = raw.toLowerCase();

  if (language === 'html') {
    const before = content.slice(Math.max(0, start - 2), start);
    if (before.endsWith('<') || before.endsWith('</')) {
      const desc = HTML_TAGS[low];
      if (desc) return { text: `<${low}> — HTML Element\n${desc}`, serverId: 'built-in html' };
    }
    const after = content.slice(end, Math.min(content.length, end + 2)).trimStart();
    if (after.startsWith(':')) {
      const css = CSS_PROPS[low];
      if (css) return { text: `${low} — CSS Property\n${css}`, serverId: 'built-in css' };
    }
    if (after.startsWith('=') || HTML_ATTRS[low]) {
      const attr = HTML_ATTRS[low];
      if (attr) return { text: `${low} — HTML Attribute\n${attr}`, serverId: 'built-in html' };
      if (low.startsWith('data-')) {
        return {
          text: `${low} — Custom Data Attribute\nAccessible in JS via \`element.dataset\`.`,
          serverId: 'built-in html',
        };
      }
      if (low.startsWith('aria-')) {
        return {
          text: `${low} — ARIA Accessibility Attribute\nProvides semantic state/labels for assistive technologies.`,
          serverId: 'built-in html',
        };
      }
    }
    const tagFallback = HTML_TAGS[low];
    if (tagFallback) return { text: `<${low}> — HTML Element\n${tagFallback}`, serverId: 'built-in html' };
    const cssFallback = CSS_PROPS[low];
    if (cssFallback) return { text: `${low} — CSS Property\n${cssFallback}`, serverId: 'built-in css' };
    const jsFallback = JS_GLOBALS[raw];
    if (jsFallback) return { text: `${raw} — Web API\n${jsFallback}`, serverId: 'built-in js' };
  }

  if (language === 'css') {
    const desc = CSS_PROPS[low];
    if (desc) return { text: `${low} — CSS Property\n${desc}`, serverId: 'built-in css' };
  }

  if (language === 'javascript' || language === 'typescript') {
    const desc = JS_GLOBALS[raw];
    if (desc) return { text: `${raw} — Built-in / Web API\n${desc}`, serverId: 'built-in js' };
  }

  if (language === 'python') {
    const desc = PYTHON_BUILTINS[raw];
    if (desc) return { text: `${raw} — Python Built-in\n${desc}`, serverId: 'built-in python' };
  }

  if (language === 'rust') {
    const desc = RUST_BUILTINS[raw];
    if (desc) return { text: `${raw} — Rust Standard Library\n${desc}`, serverId: 'built-in rust' };
  }

  if (language === 'lua') {
    const desc = LUA_BUILTINS[raw];
    if (desc) return { text: `${raw} — Lua / MindForge API\n${desc}`, serverId: 'built-in lua' };
  }

  return null;
}
