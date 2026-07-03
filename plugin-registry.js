const registry = new Map();
const dynamicEntries = new Set();
let pluginVersion = 0;

// Build a live element from a plain descriptor { type, classes, attrs, children }.
// Strings become text nodes; existing HTMLElements pass through. Default tag is 'div'.
export function buildFromDesc(desc) {
  if (desc == null || desc === false) return null;
  if (desc instanceof HTMLElement) return desc;
  if (typeof desc === 'string') return document.createTextNode(desc);
  const el = document.createElement(desc.type || 'div');
  for (const c of (desc.classes || [])) el.classList.add(c);
  for (const [k, v] of Object.entries(desc.attrs || {})) el.setAttribute(k, v);
  for (const ch of (desc.children || [])) {
    const node = buildFromDesc(ch);
    if (node) el.appendChild(node);
  }
  return el;
}

export function registerPlugin(activations, name, tagName) {
  const entry = { name, tagName };
  for (const dt of (Array.isArray(activations) ? activations : [activations])) {
    if (!registry.has(dt)) registry.set(dt, new Set());
    registry.get(dt).add(entry);
  }
  return entry;
}

export function clearPlugins() {
  for (const entry of dynamicEntries) {
    for (const [doctype, set] of registry) {
      set.delete(entry);
      if (set.size === 0) registry.delete(doctype);
    }
  }
  dynamicEntries.clear();
  pluginVersion++;
}

export function getPlugins(doctype) {
  const plugins = [];
  if (doctype && registry.has(doctype)) {
    for (const entry of registry.get(doctype)) plugins.push(entry);
  }
  if (registry.has('*')) {
    for (const entry of registry.get('*')) plugins.push(entry);
  }
  return plugins;
}

export class BasePluginElement extends HTMLElement {
  constructor() {
    super();
    this._handle = null;
    this._ctx = {};
  }

  // open(handle, ctx) — store the handle and context. The base class does not
  // subscribe to changes; plugins wire this.handle.on('change', ...) themselves.
  open(handle, ctx) {
    this._handle = handle;
    this._ctx = ctx || {};
  }

  close() {
    this._handle = null;
    this._ctx = {};
  }

  // --- context accessors ---

  get handle() { return this._handle; }
  get Automerge() { return this._ctx.Automerge; }
  get repo() { return this._ctx.repo; }
  get openDoc() { return this._ctx.openDoc; }
  get stash() { return this._ctx.stash; }

  // Back-compat aliases for existing plugins.
  get _stash() { return this._ctx.stash; }
  get _opts() { return this._ctx; }

  doc() {
    return this._handle?.doc() || null;
  }

  // --- DOM root ---

  get $() { return this.shadowRoot || this; }

  // --- definitions ---

  get def() { return this.constructor._pluginDef || {}; }

  // defFn('name') — build from plugin _fns; returns the constructed Function
  defFn(name, ...args) {
    const desc = this.def._fns?.[name];
    if (!desc) return null;
    const fn = new Function(...(desc.params || []), desc.body);
    if (args.length) return fn(...args);
    return fn;
  }

  // docFn('name') — build from live doc _fns; returns the constructed Function
  docFn(name, ...args) {
    const desc = this.doc()?._fns?.[name];
    if (!desc) return null;
    const fn = new Function(...(desc.params || []), desc.body);
    if (args.length) return fn(...args);
    return fn;
  }

  // defEl('name') — build from plugin _elements; defEl() — empty div
  defEl(name) {
    if (!name) return document.createElement('div');
    const desc = this.def._elements?.[name];
    return desc ? buildFromDesc(desc) : null;
  }

  // docEl('name') — build from live doc _elements; docEl() — empty div
  docEl(name) {
    if (!name) return document.createElement('div');
    const desc = this.doc()?._elements?.[name];
    return desc ? buildFromDesc(desc) : null;
  }

  // defStyleEl('name') — build a <style> element from plugin _styles rules
  defStyleEl(name) {
    return this._styleEl(this.def._styles?.[name]);
  }

  // docStyleEl('name') — build a <style> element from live doc _styles rules
  docStyleEl(name) {
    return this._styleEl(this.doc()?._styles?.[name]);
  }

  _styleEl(rules) {
    if (!rules) return null;
    const el = document.createElement('style');
    el.textContent = rules.map(r => `${r.selector} { ${r.body} }`).join('\n');
    return el;
  }
}

const DefProto = {
  fn(name) {
    const desc = this._fns?.[name];
    if (!desc) return null;
    return new Function(...(desc.params || []), desc.body);
  }
};

export function loadPluginFromCode(code, name, activations, pluginDoc) {
  const def = pluginDoc ? Object.assign(Object.create(DefProto), structuredClone(pluginDoc)) : Object.create(DefProto);
  const factory = new Function('BaseElement', 'def', code);
  const PluginClass = factory(BasePluginElement, def);
  PluginClass._pluginDef = def;
  const tagName = 'plugin-' + name.toLowerCase().replace(/[^a-z0-9]/g, '-') + '-v' + pluginVersion;
  if (!customElements.get(tagName)) {
    customElements.define(tagName, PluginClass);
  }
  const entry = registerPlugin(activations, name, tagName);
  dynamicEntries.add(entry);
}
