const registry = new Map();
const dynamicEntries = new Set();
let pluginVersion = 0;

export class RhiNode extends HTMLElement {
  static from(desc) {
    if (desc instanceof HTMLElement) return desc;
    const el = document.createElement(desc.type || 'rhi-node');
    for (const c of (desc.classes || [])) el.classList.add(c);
    for (const [k, v] of Object.entries(desc.attrs || {})) el.setAttribute(k, v);
    for (const ch of (desc.children || [])) {
      if (ch == null || ch === false) continue;
      el.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : RhiNode.from(ch));
    }
    return el;
  }

  toJSON() {
    const desc = { type: this.localName };
    const classes = [...this.classList];
    if (classes.length) desc.classes = classes;
    const attrs = {};
    for (const a of this.attributes) if (a.name !== 'class') attrs[a.name] = a.value;
    if (Object.keys(attrs).length) desc.attrs = attrs;
    const children = [];
    for (const node of this.childNodes) {
      if (node instanceof RhiNode) children.push(node.toJSON());
      else if (node.nodeType === Node.TEXT_NODE && node.textContent) children.push(node.textContent);
    }
    if (children.length) desc.children = children;
    return desc;
  }

  // Returns a disconnected deep clone — element is already live
  build() { return this.cloneNode(true); }

  buildStyleEl() {
    if (!this._styles) return null;
    const el = document.createElement('style');
    el.textContent = Object.values(this._styles).flat()
      .map(r => r.selector + ' { ' + r.body + ' }').join('\n');
    return el;
  }

  clone() { return this.cloneNode(true); }
  show() { console.log(JSON.stringify(this.toJSON(), null, 2)); return this; }
  get _repldisplay() { return 'element'; }

  // --- Classes ---

  addClass(...cls) {
    for (const c of cls.flat())
      if (typeof c === 'string') for (const s of c.split(' ')) if (s) this.classList.add(s);
    return this;
  }

  removeClass(...cls) {
    const remove = new Set(cls.flat().flatMap(c => typeof c === 'string' ? c.split(' ') : []));
    for (const c of remove) this.classList.remove(c);
    return this;
  }

  toggleClass(cls, force) { this.classList.toggle(cls, force); return this; }
  hasClass(cls) { return this.classList.contains(cls); }

  // --- Attributes ---

  attr(name, value) {
    if (arguments.length === 1) return this.getAttribute(name);
    this.setAttribute(name, value);
    return this;
  }

  attrs(obj) {
    for (const [k, v] of Object.entries(obj)) this.setAttribute(k, v);
    return this;
  }

  removeAttr(name) { this.removeAttribute(name); return this; }

  // type() gets/sets the HTML type attribute (specialization: type="button" etc.)
  type(newType) {
    if (arguments.length === 0) return this.getAttribute('type') || this.localName;
    this.setAttribute('type', newType);
    return this;
  }

  // --- Children ---

  text(str) { this.replaceChildren(document.createTextNode(str)); return this; }
  empty() { this.replaceChildren(); return this; }

  append(...items) {
    for (const item of items) {
      if (item == null) continue;
      super.append(item instanceof Node ? item : typeof item === 'string' ? item : RhiNode.from(item));
    }
    return this;
  }

  prepend(...items) {
    const nodes = items.filter(i => i != null).map(i =>
      i instanceof Node ? i : typeof i === 'string' ? i : RhiNode.from(i));
    super.prepend(...nodes);
    return this;
  }

  // --- Traversal (RhiNode children only) ---

  find(predicate) {
    if (predicate(this)) return this;
    for (const ch of this.children) {
      if (!(ch instanceof RhiNode)) continue;
      const found = ch.find(predicate);
      if (found) return found;
    }
    return null;
  }

  findc(cls) { return this.find(el => el.classList.contains(cls)); }

  findAll(predicate) {
    const results = [];
    for (const ch of this.children) {
      if (!(ch instanceof RhiNode)) continue;
      if (predicate(ch)) results.push(ch);
      results.push(...ch.findAll(predicate));
    }
    return results;
  }

  replace(q) {
    const src = q instanceof RhiNode ? q : RhiNode.from(q);
    for (const a of [...this.attributes]) this.removeAttribute(a.name);
    for (const a of src.attributes) this.setAttribute(a.name, a.value);
    this.className = src.className;
    this.replaceChildren(...[...src.childNodes].map(n => n.cloneNode(true)));
    return this;
  }

  // --- Events ---

  on(type, listener, options) {
    this.addEventListener(type, listener, options);
    return () => this.removeEventListener(type, listener, options);
  }

  delegate(type, selector, listener, options) {
    return this.on(type, event => {
      const m = event.target?.closest?.(selector);
      m && this.contains(m) && listener.call(m, event);
    }, options);
  }
}

customElements.define('rhi-node', RhiNode);

// --- CSS Builders ---

export class PropBuilder {
  constructor(prop, value, rule) {
    this.prop = prop;
    this.value = value;
    this._rule = rule;
  }

  set(value) {
    this.value = value;
    if (this._rule) this._rule._syncProp(this);
    return this;
  }

  remove() {
    if (this._rule) this._rule._removeProp(this.prop);
    return null;
  }

  get _repldisplay() { return 'prop'; }
}

export class RuleBuilder {
  constructor(rule, sheet, isRef) {
    this._rule = isRef ? rule : structuredClone(rule);
    this._sheet = sheet;
    this._props = null;
  }

  get selector() { return this._rule.selector; }
  set selector(s) { this._rule.selector = s; }

  _parseProps() {
    if (this._props) return this._props;
    this._props = new Map();
    if (this._rule.body) {
      for (const decl of this._rule.body.split(';')) {
        const i = decl.indexOf(':');
        if (i < 0) continue;
        const prop = decl.slice(0, i).trim();
        const val = decl.slice(i + 1).trim();
        if (prop) this._props.set(prop, val);
      }
    }
    return this._props;
  }

  _syncBody() {
    this._rule.body = [...this._parseProps()].map(([p, v]) => p + ':' + v).join(';');
    if (this._sheet) this._sheet._sync();
  }

  _syncProp(pb) {
    this._parseProps().set(pb.prop, pb.value);
    this._syncBody();
  }

  _removeProp(prop) {
    this._parseProps().delete(prop);
    this._syncBody();
  }

  get(prop) {
    return new PropBuilder(prop, this._parseProps().get(prop), this);
  }

  set(prop, value) {
    this._parseProps().set(prop, value);
    this._syncBody();
    return this;
  }

  remove(prop) {
    this._parseProps().delete(prop);
    this._syncBody();
    return this;
  }

  props() {
    return [...this._parseProps()].map(([p, v]) => new PropBuilder(p, v, this));
  }

  toJSON() { return structuredClone(this._rule); }
  toString() { return this._rule.selector + ' { ' + this._rule.body + ' }'; }
  get _repldisplay() { return 'rule'; }
}

export class SheetBuilder {
  constructor(name, rules, pluginEl) {
    this._name = name;
    this._rules = (rules || []).map(r => structuredClone(r));
    this._pluginEl = pluginEl;
    this._el = null;
  }

  get name() { return this._name; }

  rule(selector) {
    const r = this._rules.find(r => r.selector === selector);
    return r ? new RuleBuilder(r, this, true) : null;
  }

  rules() {
    return this._rules.map(r => new RuleBuilder(r, this, true));
  }

  add(selector, body) {
    const r = { selector, body: body || '' };
    this._rules.push(r);
    this._sync();
    return new RuleBuilder(r, this, true);
  }

  remove(selector) {
    const i = this._rules.findIndex(r => r.selector === selector);
    if (i >= 0) this._rules.splice(i, 1);
    this._sync();
    return this;
  }

  _sync() {
    if (!this._el) return;
    this._el.textContent = this._rules.map(r => r.selector + ' { ' + r.body + ' }').join('\n');
  }

  toJSON() { return this._rules.map(r => structuredClone(r)); }

  build() {
    const el = document.createElement('style');
    el.textContent = this._rules.map(r => r.selector + ' { ' + r.body + ' }').join('\n');
    this._el = el;
    return el;
  }

  toString() { return this._rules.map(r => r.selector + ' { ' + r.body + ' }').join('\n'); }
  get _repldisplay() { return 'sheet'; }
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
    this._onChange = null;
    this._stash = null;
    this._opts = null;
  }

  open(handle, opts) {
    this._handle = handle;
    this._opts = opts || {};
    this._stash = this._opts.stash;
    this._onChange = () => this.render();
    handle.on('change', this._onChange);
    this.render();
  }

  close() {
    if (this._handle && this._onChange) {
      this._handle.off('change', this._onChange);
    }
    this._handle = null;
    this._onChange = null;
  }

  doc() {
    return this._handle?.doc() || null;
  }

  render() { /* override in plugin */ }

  // --- DOM root / query ---

  get $() { return this.shadowRoot || this; }

  query(sel) { return this.$.querySelector(sel); }
  queryAll(sel) { return this.$.querySelectorAll(sel); }

  // --- element descriptors ---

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

  // defEl('name') — build from plugin _elements; defEl() — empty rhi-node
  defEl(name) {
    if (!name) return document.createElement('rhi-node');
    const desc = this.def._elements?.[name];
    if (!desc) return null;
    const el = RhiNode.from(desc);
    const styles = this.def._styles;
    if (styles && el instanceof RhiNode) {
      el._styles = Object.fromEntries(
        Object.entries(styles).map(([k, v]) => [k, v.map(r => structuredClone(r))])
      );
    }
    return el;
  }

  // docEl('name') — build from live doc _elements; docEl() — empty rhi-node
  docEl(name) {
    if (!name) return document.createElement('rhi-node');
    const doc = this.doc();
    const desc = doc?._elements?.[name];
    if (!desc) return null;
    const el = RhiNode.from(desc);
    const styles = doc._styles;
    if (styles && el instanceof RhiNode) {
      el._styles = Object.fromEntries(
        Object.entries(styles).map(([k, v]) => [k, v.map(r => structuredClone(r))])
      );
    }
    return el;
  }

  // --- style builders ---

  css(selector) {
    return (body) => ({ selector, body });
  }

  defStyle(name) {
    const rules = this.def._styles?.[name];
    if (!rules) return null;
    return new SheetBuilder(name, rules, this);
  }

  buildStyle(rules) {
    if (rules instanceof SheetBuilder) return rules.build();
    const el = document.createElement('style');
    el.textContent = rules.map(r => `${r.selector} { ${r.body} }`).join('\n');
    return el;
  }

  buildElement(desc) {
    if (desc instanceof HTMLElement) return desc;
    if (typeof desc === 'string' || typeof desc === 'number') return document.createTextNode(String(desc));
    return RhiNode.from(desc);
  }

  // --- element placement ---

  _resolve(nodeOrSel) {
    return typeof nodeOrSel === 'string' ? this.query(nodeOrSel) : nodeOrSel;
  }

  _build(descs) {
    return descs.map(d => {
      if (d instanceof HTMLElement) return d;
      if (typeof d !== 'string') return RhiNode.from(d);
      const style = this.defStyle(d);
      if (style) return style.build();
      const el = this.defEl(d);
      return el || document.createTextNode(d);
    });
  }

  replace(nodeOrSel, ...descs) {
    const built = this._build(descs);
    this._resolve(nodeOrSel).replaceWith(...built);
    return built;
  }

  appendAt(nodeOrSel, ...descs) {
    const built = this._build(descs);
    this._resolve(nodeOrSel).append(...built);
    return built;
  }

  prependAt(nodeOrSel, ...descs) {
    const built = this._build(descs);
    this._resolve(nodeOrSel).prepend(...built);
    return built;
  }

  beforeAt(nodeOrSel, ...descs) {
    const built = this._build(descs);
    built.forEach(el => this._resolve(nodeOrSel).before(el));
    return built;
  }

  afterAt(nodeOrSel, ...descs) {
    const built = this._build(descs);
    built.reverse().forEach(el => this._resolve(nodeOrSel).after(el));
    return built;
  }

  // --- event binding ---

  bind(nodeOrType, typeOrListener, listenerOrOptions, maybeOptions) {
    if (typeof nodeOrType === 'string') {
      return this.bind(this.$, nodeOrType, typeOrListener, listenerOrOptions);
    }
    const [node, type, listener, options] = [nodeOrType, typeOrListener, listenerOrOptions, maybeOptions];
    node.addEventListener(type, listener, options);
    return () => node.removeEventListener(type, listener, options);
  }

  delegate(nodeOrType, typeOrSelector, selectorOrListener, listenerOrOptions, maybeOptions) {
    let node, type, selector, listener, options;
    if (typeof nodeOrType === 'string') {
      [node, type, selector, listener, options] =
        [this.$, nodeOrType, typeOrSelector, selectorOrListener, listenerOrOptions];
    } else {
      [node, type, selector, listener, options] =
        [nodeOrType, typeOrSelector, selectorOrListener, listenerOrOptions, maybeOptions];
    }
    return this.bind(node, type, event => {
      const m = event.target?.closest?.(selector);
      m && (node === m.ownerDocument.defaultView || node.contains(m)) && listener.call(m, event);
    }, options);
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
