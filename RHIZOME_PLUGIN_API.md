# Plugin API

How to write a Rhizome plugin. A plugin is a custom element that renders and
edits one Automerge document. This doc is the authoring reference — read it
before generating a plugin.

## How a plugin is loaded

A plugin is stored as an Automerge document. The loader (`loadPluginFromCode`
in `plugin-registry.js`) takes the plugin's source code and runs it as:

```js
const factory = new Function('BaseElement', 'def', code);
const PluginClass = factory(BasePluginElement, def);
```

So your code runs with two injected variables in scope:

- **`BaseElement`** — the `BasePluginElement` class to extend (see surface below).
- **`def`** — this plugin's own definition object (the plugin document itself,
  a structured clone). Carries `def._elements`, `def._styles`, `def._fns`, and
  the `def.fn(name)` helper.

Your code **must `return` a class** that extends `BaseElement`:

```js
return class extends BaseElement {
  // ...
}
```

The class is registered as a custom element and instantiated once per open
document. The host calls `open(handle, ctx)` on activation and `close()` on
teardown.

## The plugin document

A plugin is authored as a document with these fields:

| Field        | Purpose |
|--------------|---------|
| `__doctype`  | `'string'` — tells the loader the code lives in `content`. |
| `name`       | Display name (tab label), e.g. `'JSON'`. |
| `doctype`    | Which document type(s) this plugin activates for. A string, an array of strings, or `'*'` for all doctypes. |
| `content`    | The plugin source: a string whose body is `return class extends BaseElement { ... }`. |
| `_elements`  | *(optional)* Named element descriptors — reusable DOM templates. |
| `_styles`    | *(optional)* Named stylesheets — arrays of `{ selector, body }` rules. |
| `_fns`       | *(optional)* Named serialized functions — `{ params, body }` reconstructed on demand. |

The target document (the one the plugin renders) has its own `__doctype`
field; that value is matched against each plugin's `doctype` to decide which
plugins appear as tabs.

## What the host passes to `open(handle, ctx)`

- **`handle`** — the Automerge document handle for the target document.
  - `handle.doc()` → current document snapshot (plain object).
  - `handle.change(d => { ... })` → mutate the document.
  - `handle.on('change', fn)` / `handle.off('change', fn)` → subscribe / unsubscribe.
  - `handle.url` → the document's URL.
  - Advanced: `handle.history()`, `handle.view(heads)` for time-travel.
- **`ctx`** — `{ Automerge, repo, openDoc, stash, groupUrl }`. You normally read
  these through the getters on the base class rather than off `ctx` directly.

## BaseElement surface

Everything a plugin gets from `BaseElement`. Prefer these over reaching into
internals.

### Lifecycle (override these)

| Member | Notes |
|--------|-------|
| `open(handle, ctx)` | Called on activation. Call `super.open(handle, ctx)` first, then do setup. The base class **does not** subscribe to changes or auto-render — wire `this.handle.on('change', ...)` yourself. |
| `close()` | Called on teardown. Unsubscribe your change listener, then call `super.close()`. |
| `connectedCallback()` | Standard custom-element hook. Attach the shadow root and build initial DOM here. |

### Context accessors (getters)

| Getter | Returns |
|--------|---------|
| `this.handle` | The document handle. |
| `this.doc()` | `this.handle.doc()` or `null`. Current document snapshot. |
| `this.Automerge` | The Automerge library object (for `Automerge.splice`, etc.). |
| `this.repo` | The Automerge `Repo` (to find/create other documents). |
| `this.openDoc` | `(url, groupUrl?) => void` — open another document in the app. |
| `this.stash` | Per-document scratch object. Persists across tab switches for the same doc; use it for UI state (scroll position, collapse state). |

### DOM

| Member | Notes |
|--------|-------|
| `this.$` | The render root: `this.shadowRoot` if a shadow root is attached, else the element itself. Use `this.$.querySelector(...)`, `this.$.append(...)`, `this.$.addEventListener(...)` directly. |

### Definition & document builders

These turn `_elements` / `_styles` / `_fns` entries into live DOM / functions.
`def*` reads from the **plugin definition** (`this.def`); `doc*` reads from the
**target document** (`this.doc()`), letting a document override the plugin's
templates.

| Member | Returns |
|--------|---------|
| `this.def` | This plugin's definition object (`this.constructor._pluginDef`). |
| `this.defEl(name)` | Element built from `def._elements[name]`. `defEl()` with no name → empty `<div>`. |
| `this.docEl(name)` | Element built from the target doc's `_elements[name]`. |
| `this.defStyleEl(name)` | `<style>` element built from `def._styles[name]`. |
| `this.docStyleEl(name)` | `<style>` element built from the target doc's `_styles[name]`. |
| `this.defFn(name, ...args)` | Function built from `def._fns[name]`. With args, calls it; without, returns the function. |
| `this.docFn(name, ...args)` | Same, from the target doc's `_fns[name]`. |
| `def.fn(name)` | (On the injected `def`, not `this`.) Returns the constructed function from `def._fns[name]`. Handy at the top of `content` to pull reusable classes out of `_fns`. |

### Module-level helper

| Export | Notes |
|--------|-------|
| `buildFromDesc(desc)` | Build a live element from a descriptor `{ type, classes, attrs, children }`. Not injected into plugin code — if you need it inside a plugin, copy a small local `_buildEl` (see json-viewer) or use `defEl`/`docEl`. |

## Descriptor formats

**Element descriptor** (`_elements` entries, `buildFromDesc` input):

```js
{ type: 'div',                       // tag name; defaults to 'div'
  classes: ['shell', 'active'],      // class list
  attrs: { tabindex: '0' },          // attributes
  children: [                        // strings become text nodes
    'label text',
    { type: 'span', classes: ['x'] }
  ] }
```

**Style rules** (`_styles` entries): an array of `{ selector, body }`:

```js
[ { selector: ':host', body: 'display:flex;height:100%' },
  { selector: '.shell', body: 'background:#1e1e2e;color:#cdd6f4' } ]
```

**Serialized function** (`_fns` entries): `{ params, body }`, reconstructed via
`new Function(...params, body)`. Use this to ship reusable classes/helpers as
document data instead of baking them into `BaseElement`.

```js
{ params: [], body: "return class { /* ... */ }" }
```

## Change-subscription pattern

`BaseElement` no longer auto-subscribes. A reactive plugin wires it up itself:

```js
open(handle, ctx) {
  super.open(handle, ctx);
  // ...your setup...
  this._onChange = () => this.render();
  handle.on('change', this._onChange);
  this.render();
}

close() {
  if (this._handle && this._onChange) this._handle.off('change', this._onChange);
  this._onChange = null;
  super.close();
}
```

`render()` is not special — it's just a method you define and call. A plugin
that isn't reactive (e.g. the REPL) can skip the subscription entirely.

## Writing to the document

```js
this._handle.change(d => { d.count = (d.count || 0) + 1; });
```

For text fields, use Automerge splice so concurrent edits merge:

```js
this._handle.change(d => { this.Automerge.splice(d, ['content'], start, delCount, insertStr); });
```

Guard against missing fields on first open:

```js
if (this.doc()?.content === undefined) this._handle.change(d => { d.content = ''; });
```

## Skeleton template

Copy this and fill in the marked spots. It is a complete, reactive plugin.

```js
return class extends BaseElement {
  constructor() {
    super();
    // --- init instance state here ---
  }

  connectedCallback() {
    this.attachShadow({ mode: 'open' });
    // Build initial DOM from _styles.main and _elements.shell (or createElement directly).
    this.$.append(this.defStyleEl('main'), this.defEl('shell'));

    // Wire up UI events on the render root. Use closest() for delegation:
    this.$.addEventListener('click', e => {
      const btn = e.target.closest('.my-btn');
      if (btn) this._onButton();
    });
  }

  open(handle, ctx) {
    super.open(handle, ctx);
    // --- per-open setup (reset cursors, read ctx via this.Automerge etc.) ---

    // Subscribe to document changes and paint once.
    this._onChange = () => this.render();
    handle.on('change', this._onChange);
    this.render();
  }

  close() {
    if (this._handle && this._onChange) this._handle.off('change', this._onChange);
    this._onChange = null;
    super.close();
  }

  render() {
    const doc = this.doc();
    if (!doc) return;
    // --- read doc, update this.$ DOM to match ---
  }

  _onButton() {
    // --- mutate the document ---
    this._handle.change(d => { /* ... */ });
  }
};
```

Pair the `content` above with `_styles` and `_elements` in the plugin document:

```js
export default {
  __doctype: 'string',
  name: 'MyPlugin',
  doctype: 'my-doctype',            // or '*' for all
  _styles: {
    main: [
      { selector: ':host', body: 'display:flex;flex-direction:column;height:100%' },
      { selector: '.shell', body: 'flex:1;background:#1e1e2e;color:#cdd6f4' },
      { selector: '.my-btn', body: 'cursor:pointer' }
    ]
  },
  _elements: {
    shell: { type: 'div', classes: ['shell'], children: [
      { type: 'button', classes: ['my-btn'], children: ['Click'] }
    ] }
  },
  content: `return class extends BaseElement { /* ...as above... */ }`
};
```

