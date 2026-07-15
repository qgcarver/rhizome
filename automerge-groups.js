//import * as Automerge from "https://esm.sh/@automerge/vanillajs/slim?bundle-deps";
import * as Automerge from "https://esm.sh/@automerge/vanillajs@2.4.0/slim?bundle-deps";
import { loadPluginFromCode, clearPlugins } from './plugin-registry.js';
import builtinJsonViewer from './builtin-json-viewer.js';
import builtinTextEditor from './builtin-text-editor.js';

const { Repo, IndexedDBStorageAdapter, WebSocketClientAdapter } = Automerge;

function isValidAutomergeUrl(url) {
  return typeof url === 'string' && url.startsWith('automerge:');
}

await Automerge.initializeWasm(
  fetch("https://esm.sh/@automerge/automerge@3.1.2/dist/automerge.wasm")
);

const STORAGE_KEY = 'automerge-groups';
const SERVERS_KEY = 'automerge-recent-servers';
const PLUGINS_KEY = 'rhizome-plugins';
const DEFAULT_SERVER = 'wss://sync3.automerge.org';

const BUILTIN_PLUGIN_DEFS = [builtinJsonViewer, builtinTextEditor];

function loadJSON(key, fallback = []) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; }
  catch { return fallback; }
}

function saveJSON(key, val) {
  localStorage.setItem(key, JSON.stringify(val));
}

function addRecentServer(server) {
  const servers = loadJSON(SERVERS_KEY);
  if (!servers.includes(server)) {
    servers.unshift(server);
    saveJSON(SERVERS_KEY, servers.slice(0, 10));
  }
}

const sidebarCSS = `
  :host {
    display: block;
    height: 100%;
    font-family: InterVariable, Inter, sans-serif;
    font-size: 13px;
    color: #e0e0e0;
    background: #1e1e2e;
  }
  .sidebar {
    height: 100%;
    overflow-y: auto;
    padding: 8px;
    box-sizing: border-box;
  }
  .sidebar-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }
  .sidebar-header h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    flex: 1;
  }
  .header-buttons {
    display: flex;
    gap: 4px;
  }
  .remove-group-btn {
    padding: 2px 6px;
    font-size: 12px;
    color: #f38ba8;
    background: none;
    border: 1px solid #45475a;
  }
  .remove-group-btn:hover { background: #313244; }
  button {
    background: #313244;
    color: #cdd6f4;
    border: 1px solid #45475a;
    border-radius: 4px;
    padding: 2px 8px;
    cursor: pointer;
    font-size: 12px;
  }
  button:hover { background: #45475a; }
  .add-group-form {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 8px;
    padding: 8px;
    background: #181825;
    border-radius: 6px;
  }
  .add-group-form input {
    background: #313244;
    color: #cdd6f4;
    border: 1px solid #45475a;
    border-radius: 4px;
    padding: 4px 6px;
    font-size: 12px;
    outline: none;
  }
  .add-group-form input:focus { border-color: #89b4fa; }
  .form-buttons {
    display: flex;
    gap: 4px;
  }
  .delete-group-form {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 8px;
    padding: 8px;
    background: #181825;
    border-radius: 6px;
  }
  .delete-group-form select {
    background: #313244;
    color: #cdd6f4;
    border: 1px solid #45475a;
    border-radius: 4px;
    padding: 4px 6px;
    font-size: 12px;
    outline: none;
  }
  .delete-group-form select:focus { border-color: #89b4fa; }
  .delete-confirm-btn {
    color: #1e1e2e;
    background: #f38ba8;
    border-color: #f38ba8;
    font-weight: 600;
  }
  .delete-confirm-btn:hover { background: #eba0ac; }
  .delete-confirm-btn:disabled { opacity: 0.5; cursor: default; }
  .group-section {
    margin-bottom: 6px;
  }
  .group-header {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 2px;
    cursor: pointer;
    user-select: none;
    border-radius: 4px;
  }
  .group-header:hover { background: #313244; }
  .group-toggle {
    width: 12px;
    font-size: 10px;
    text-align: center;
    flex-shrink: 0;
  }
  .group-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 500;
  }
  .group-url {
    font-size: 10px;
    color: #6c7086;
    padding: 0 18px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }
  .group-url:hover { color: #89b4fa; }
  .add-doc-btn, .reload-plugins-btn {
    padding: 0 5px;
    font-size: 14px;
    line-height: 1;
    visibility: hidden;
  }
  .group-header:hover .add-doc-btn,
  .group-header:hover .reload-plugins-btn { visibility: visible; }
  .group-docs {
    padding-left: 18px;
  }
  .group-docs.collapsed { display: none; }
  .doc-item {
    padding: 3px 6px;
    border-radius: 4px;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .doc-item:hover { background: #313244; }
  .doc-item.selected { background: #45475a; }
`;

class GroupSidebar extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    // serverUrl -> Repo
    this.repos = new Map();
    // { server, groupUrl, repo, handle, collapsed }[]
    this.groups = [];
    this.selectedDocUrl = null;
    this.pluginListUrl = null;
    this.pluginListServer = null;
    this.pluginListHandle = null;
  }

  connectedCallback() {
    this.shadowRoot.innerHTML = `<style>${sidebarCSS}</style>`;
    const sidebar = this.buildElement({ type: 'div', attrs: { class: 'sidebar' }, children: [
      { type: 'div', attrs: { class: 'sidebar-header' }, children: [
        { type: 'h3', children: ['Groups'] },
        { type: 'div', attrs: { class: 'header-buttons' }, children: [
          { type: 'button', attrs: { class: 'add-group-btn' }, children: ['+ Group'] },
          { type: 'button', attrs: { class: 'remove-group-btn' }, children: ['\u00d7'] },
        ]},
      ]},
      { type: 'div', attrs: { class: 'delete-group-form', style: 'display:none' }, children: [
        { type: 'select', attrs: { class: 'delete-group-select' } },
        { type: 'div', attrs: { class: 'form-buttons' }, children: [
          { type: 'button', attrs: { class: 'delete-confirm-btn', disabled: '' }, children: ['Delete'] },
          { type: 'button', attrs: { class: 'cancel-delete-btn' }, children: ['Cancel'] },
        ]},
      ]},
      { type: 'div', attrs: { class: 'add-group-form', style: 'display:none' }, children: [
        { type: 'input', attrs: { class: 'server-input', placeholder: DEFAULT_SERVER, list: 'recent-servers' } },
        { type: 'datalist', attrs: { id: 'recent-servers' } },
        { type: 'input', attrs: { class: 'group-name-input', placeholder: 'Group name' } },
        { type: 'input', attrs: { class: 'group-url-input', placeholder: 'Or paste group URL to join' } },
        { type: 'div', attrs: { class: 'form-buttons' }, children: [
          { type: 'button', attrs: { class: 'create-group-btn' }, children: ['Create'] },
          { type: 'button', attrs: { class: 'join-group-btn' }, children: ['Join'] },
          { type: 'button', attrs: { class: 'cancel-group-btn' }, children: ['Cancel'] },
        ]}
      ]},
      { type: 'div', attrs: { class: 'group-list' } }
    ]});
    this.shadowRoot.appendChild(sidebar);

    this.updateServerDatalist();

    // Event delegation
    this.delegate('click', '.add-group-btn', () => this.toggleForm(true));
    this.delegate('click', '.cancel-group-btn', () => this.toggleForm(false));
    this.delegate('click', '.remove-group-btn', () => this.toggleDeleteForm(true));
    this.delegate('click', '.cancel-delete-btn', () => this.toggleDeleteForm(false));
    this.delegate('change', '.delete-group-select', () => {
      const sel = this.$['delete-group-select'];
      this.$['delete-confirm-btn'].disabled = sel.value === '';
    });
    this.delegate('click', '.delete-confirm-btn', () => this.deleteSelectedGroup());
    this.delegate('click', '.create-group-btn', () => this.createGroup());
    this.delegate('click', '.join-group-btn', () => this.joinGroup());
    this.delegate('click', '.group-toggle', e => {
      const section = e.target.closest('.group-section');
      if (!section || section.classList.contains('plugin-section')) return;
      const idx = +section.dataset.index;
      this.groups[idx].collapsed = !this.groups[idx].collapsed;
      this.renderGroups();
    });
    this.delegate('click', '.group-name', e => {
      const section = e.target.closest('.group-section');
      if (!section) return;
      if (section.classList.contains('plugin-section')) {
        if (!this.pluginListHandle) return;
        this.selectedDocUrl = this.pluginListUrl;
        this.renderGroups();
        this.dispatchEvent(new CustomEvent('doc-select', {
          bubbles: true, composed: true,
          detail: { handle: this.pluginListHandle, url: this.pluginListUrl, groupName: 'Plugins', Automerge, repo: this.getOrCreateRepo(this.pluginListServer || DEFAULT_SERVER), groupUrl: null }
        }));
        return;
      }
      const idx = +section.dataset.index;
      const g = this.groups[idx];
      if (!g.handle) return;
      this.selectedDocUrl = g.groupUrl;
      this.renderGroups();
      this.dispatchEvent(new CustomEvent('doc-select', {
        bubbles: true,
        composed: true,
        detail: { handle: g.handle, url: g.groupUrl, groupName: g.handle.doc()?.name || 'Unknown', Automerge, repo: g.repo, groupUrl: g.groupUrl }
      }));
    });
    this.delegate('click', '.add-doc-btn', e => {
      e.stopPropagation();
      const section = e.target.closest('.group-section');
      if (section) this.addDoc(+section.dataset.index);
    });
    this.delegate('click', '.doc-item', async e => {
      const url = e.target.dataset.url;
      const section = e.target.closest('.group-section');
      if (!url || !section) return;
      const idx = +section.dataset.index;
      const g = this.groups[idx];
      this.selectedDocUrl = url;
      this.renderGroups();
      const handle = await g.repo.find(url);
      this.dispatchEvent(new CustomEvent('doc-select', {
        bubbles: true,
        composed: true,
        detail: { handle, url, groupName: g.handle?.doc()?.name || 'Unknown', Automerge, repo: g.repo, groupUrl: g.groupUrl }
      }));
    });
    this.delegate('click', '.group-url', function(e) {
      const url = this.dataset.url;
      if (url) {
        const el = this;
        navigator.clipboard.writeText(url).then(() => {
          const orig = el.textContent;
          el.textContent = 'Copied!';
          setTimeout(() => { el.textContent = orig; }, 1000);
        });
      }
    });

    // Keyboard: Enter in inputs triggers create/join
    this.delegate('keydown', '.group-name-input', e => {
      if (e.key === 'Enter') this.createGroup();
    });
    this.delegate('keydown', '.group-url-input', e => {
      if (e.key === 'Enter') this.joinGroup();
    });

    // Plugin events
    this.delegate('click', '.reload-plugins-btn', e => {
      e.stopPropagation();
      this.reloadPlugins();
    });

    this.loadGroups();
    this.initPluginDoc();
  }

  get $() {
    const root = this.shadowRoot;
    return new Proxy({}, { get: (_, n) => root.querySelector(`.${n}`) });
  }

  buildElement(desc) {
    if (typeof desc === 'string' || typeof desc === 'number')
      return document.createTextNode(String(desc));
    const node = document.createElement(desc.type);
    for (const key in (desc.attrs || {}))
      node.setAttribute(key, desc.attrs[key]);
    for (const child of (desc.children || []))
      if (child != null && child !== false) node.appendChild(this.buildElement(child));
    return node;
  }

  setElements(node, descs) {
    node.replaceChildren(...descs.map(d => this.buildElement(d)));
  }

  delegate(type, selector, listener) {
    this.shadowRoot.addEventListener(type, event => {
      const m = event.target?.closest?.(selector);
      if (m && this.shadowRoot.contains(m)) listener.call(m, event);
    });
  }

  toggleForm(show) {
    const form = this.$['add-group-form'];
    form.style.display = show ? '' : 'none';
    if (show) {
      this.toggleDeleteForm(false);
      this.$['group-name-input'].value = '';
      this.$['group-url-input'].value = '';
      this.$['group-name-input'].focus();
    }
  }

  toggleDeleteForm(show) {
    const form = this.$['delete-group-form'];
    form.style.display = show ? '' : 'none';
    if (show) {
      this.toggleForm(false);
      const sel = this.$['delete-group-select'];
      const options = [{ type: 'option', attrs: { value: '', disabled: '', selected: '' }, children: ['Select a group...'] }];
      for (let i = 0; i < this.groups.length; i++) {
        const doc = this.groups[i].handle?.doc?.();
        const name = doc?.name || 'Loading...';
        options.push({ type: 'option', attrs: { value: String(i) }, children: [name] });
      }
      this.setElements(sel, options);
      this.$['delete-confirm-btn'].disabled = true;
    }
  }

  deleteSelectedGroup() {
    const sel = this.$['delete-group-select'];
    const idx = +sel.value;
    if (isNaN(idx) || idx < 0 || idx >= this.groups.length) return;
    this.groups.splice(idx, 1);
    this.persistGroups();
    this.toggleDeleteForm(false);
    this.renderGroups();
  }

  updateServerDatalist() {
    const dl = this.shadowRoot.querySelector('#recent-servers');
    if (!dl) return;
    const servers = loadJSON(SERVERS_KEY);
    this.setElements(dl, servers.map(s => ({ type: 'option', attrs: { value: s } })));
  }

  getOrCreateRepo(server) {
    if (this.repos.has(server)) return this.repos.get(server);
    const repo = new Repo({
      storage: new IndexedDBStorageAdapter(),
      network: [new WebSocketClientAdapter(server)]
    });
    this.repos.set(server, repo);
    return repo;
  }

  async createGroup() {

    const server = this.$['server-input'].value.trim() || DEFAULT_SERVER;
    const name = this.$['group-name-input'].value.trim() || 'Untitled Group';

    const repo = this.getOrCreateRepo(server);
    const handle = repo.create({ __doctype: 'group', name, server, docs: [] });

    addRecentServer(server);
    this.updateServerDatalist();

    this.groups.push({ server, groupUrl: handle.url, repo, handle, collapsed: false });
    this.persistGroups();
    this.renderGroups();
    this.toggleForm(false);
    this.watchGroup(this.groups.length - 1);
  }

  async joinGroup() {

    const server = this.$['server-input'].value.trim() || DEFAULT_SERVER;
    const groupUrl = this.$['group-url-input'].value.trim();

    if (!groupUrl || !isValidAutomergeUrl(groupUrl)) {
      this.$['group-url-input'].style.borderColor = '#f38ba8';
      setTimeout(() => { this.$['group-url-input'].style.borderColor = ''; }, 1500);
      return;
    }

    // Check if already added
    if (this.groups.some(g => g.groupUrl === groupUrl)) {
      this.toggleForm(false);
      return;
    }

    const repo = this.getOrCreateRepo(server);
    const handle = await repo.find(groupUrl);

    addRecentServer(server);
    this.updateServerDatalist();

    this.groups.push({ server, groupUrl, repo, handle, collapsed: false });
    this.persistGroups();
    this.renderGroups();
    this.toggleForm(false);
    this.watchGroup(this.groups.length - 1);
  }

  async openDoc(url, groupUrl) {
    const g = groupUrl ? this.groups.find(g => g.groupUrl === groupUrl) : null;
    const repo = g?.repo || this.repos.values().next().value;
    if (!repo) return;
    const handle = await repo.find(url);
    this.selectedDocUrl = url;
    this.renderGroups();
    this.dispatchEvent(new CustomEvent('doc-select', {
      bubbles: true, composed: true,
      detail: { handle, url, Automerge, repo, groupUrl: groupUrl || null }
    }));
  }

  async addDoc(groupIdx) {
    const g = this.groups[groupIdx];
    if (!g) return;
    const input = prompt('Document name (or paste an automerge: URL to add existing):');
    if (input === null) return;

    const trimmed = input.trim();
    if (trimmed.startsWith('automerge:')) {
      const docUrl = trimmed;
      const handle = await g.repo.find(docUrl);
      const doc = handle.doc();
      const docName = doc?.name || doc?.__doctype || 'Untitled';
      g.handle.change(d => {
        if (!d.docs) d.docs = [];
        d.docs.push({ name: docName, url: docUrl });
      });
    } else {
      const docName = trimmed || 'Untitled';
      const docHandle = g.repo.create();
      g.handle.change(d => {
        if (!d.docs) d.docs = [];
        d.docs.push({ name: docName, url: docHandle.url });
      });
    }
    this.renderGroups();
  }

  watchGroup(idx) {
    const g = this.groups[idx];
    if (!g) return;
    g.handle.on('change', () => this.renderGroups());
  }

  async loadGroups() {

    const saved = loadJSON(STORAGE_KEY);
    const pending = [];
    for (const { server, groupUrl } of saved) {
      try {
        const repo = this.getOrCreateRepo(server);
        const idx = this.groups.length;
        this.groups.push({ server, groupUrl, repo, handle: null, collapsed: false });
        pending.push(repo.find(groupUrl).then(handle => {
          this.groups[idx].handle = handle;
          this.watchGroup(idx);
          this.renderGroups();
        }));
      } catch (e) {
        console.warn('Failed to load group', groupUrl, e);
      }
    }
    this.renderGroups();
    await Promise.allSettled(pending);
  }

  persistGroups() {
    saveJSON(STORAGE_KEY, this.groups.map(g => ({ server: g.server, groupUrl: g.groupUrl })));
  }

  async initPluginDoc() {
    const saved = loadJSON(PLUGINS_KEY, null);
    const server = saved?.server || DEFAULT_SERVER;
    const repo = this.getOrCreateRepo(server);

    if (saved && saved.url) {
      this.pluginListUrl = saved.url;
      this.pluginListServer = server;
      this.pluginListHandle = await repo.find(saved.url);
    } else {
      const handle = repo.create({
        name: 'Plugins',
        __doctype: 'plugin-registry',
        __schema: {
          name: 'string — display name for this plugin list',
          doctype: 'string — always "plugin-registry"',
          plugins: [{
            url: 'string — automerge: URL of a text doc with lines[]',
            name: 'string — plugin name',
            doctype: 'string — doctype this plugin activates on'
          }]
        },
        plugins: []
      });
      this.pluginListUrl = handle.url;
      this.pluginListServer = server;
      this.pluginListHandle = handle;
      saveJSON(PLUGINS_KEY, { url: handle.url, server });
    }

    this.pluginListHandle.on('change', () => this.renderGroups());
    this.renderGroups();
    await this.reloadPlugins();
  }

  async ensureBuiltinPlugins() {
    const repo = this.getOrCreateRepo(this.pluginListServer || DEFAULT_SERVER);

    for (const def of BUILTIN_PLUGIN_DEFS) {
      const listDoc = this.pluginListHandle.doc();
      if (listDoc?.plugins?.some(p => p.source?.type === 'builtin' && p.source.name === def.name)) continue;

      const handle = repo.create(def);

      this.pluginListHandle.change(d => {
        if (!d.plugins) d.plugins = [];
        d.plugins.push({
          name: def.name,
          activations: [].concat(def.doctype),
          url: handle.url,
          source: { type: 'builtin', name: def.name }
        });
      });
    }
  }

  async _waitForDoc(handle) {
    let doc = handle.doc();
    if (!doc) {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Timeout waiting for doc')), 10000);
        handle.once('change', () => { clearTimeout(timeout); resolve(); });
      });
      doc = handle.doc();
    }
    return doc;
  }

  _extractCode(pluginDoc) {
    const dt = pluginDoc.__doctype;
    if (dt === 'string') return pluginDoc.content;
    if (dt === 'text') return pluginDoc.lines?.join('\n');
    return null;
  }

  async reloadPlugins() {
    if (!this.pluginListHandle) return;
    await this.ensureBuiltinPlugins();

    try {
      const listDoc = this.pluginListHandle.doc();

      if (!listDoc || !listDoc.plugins) {
        console.warn('Plugin list doc has no plugins array');
        return;
      }

      clearPlugins();

      const repo = this.getOrCreateRepo(this.pluginListServer || DEFAULT_SERVER);
      for (const entry of listDoc.plugins) {
        try {
          const pluginHandle = await repo.find(entry.url);
          const pluginDoc = await this._waitForDoc(pluginHandle);
          const code = this._extractCode(pluginDoc);

          if (!code) {
            console.warn('No loadable code:', entry.name);
            continue;
          }

          loadPluginFromCode(code, entry.name, entry.activations, pluginDoc);
        } catch (e) {
          console.warn('Failed to load plugin', entry.name, e);
        }
      }

      this.dispatchEvent(new CustomEvent('plugins-reloaded', { bubbles: true, composed: true }));
    } catch (e) {
      console.error('Failed to reload plugins', e);
    }
  }

  renderGroups() {
    const list = this.$['group-list'];
    const descs = this.groups.map((g, i) => {
      const doc = g.handle?.doc?.() ?? null;
      const name = doc?.name || 'Loading...';
      const docs = doc?.docs || [];
      const collapsed = g.collapsed;
      const shortUrl = g.groupUrl.slice(0, 30) + '...';

      return {
        type: 'div', attrs: { class: 'group-section', 'data-index': String(i) }, children: [
          { type: 'div', attrs: { class: 'group-header' }, children: [
            { type: 'span', attrs: { class: 'group-toggle' }, children: [collapsed ? '+' : '-'] },
            { type: 'span', attrs: { class: 'group-name' }, children: [name] },
            { type: 'button', attrs: { class: 'add-doc-btn' }, children: ['+'] },
          ]},
          { type: 'div', attrs: { class: 'group-url', 'data-url': g.groupUrl }, children: [shortUrl] },
          { type: 'div', attrs: { class: `group-docs${collapsed ? ' collapsed' : ''}` }, children:
            docs.map(d => ({
              type: 'div',
              attrs: {
                class: `doc-item${d.url === this.selectedDocUrl ? ' selected' : ''}`,
                'data-url': d.url
              },
              children: [d.name || 'Untitled']
            }))
          }
        ]
      };
    });

    if (this.pluginListHandle) {
      const shortUrl = this.pluginListUrl.slice(0, 30) + '...';

      descs.push({
        type: 'div', attrs: { class: 'group-section plugin-section' }, children: [
          { type: 'div', attrs: { class: 'group-header' }, children: [
            { type: 'span', attrs: { class: 'group-toggle' } },
            { type: 'span', attrs: { class: 'group-name' }, children: ['Plugins'] },
            { type: 'button', attrs: { class: 'reload-plugins-btn' }, children: ['\u21bb'] },
          ]},
          { type: 'div', attrs: { class: 'group-url', 'data-url': this.pluginListUrl }, children: [shortUrl] },
        ]
      });
    }

    this.setElements(list, descs);
  }
}

customElements.define('group-sidebar', GroupSidebar);

export { GroupSidebar };
