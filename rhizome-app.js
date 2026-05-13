import { getPlugins } from './plugin-registry.js';

const appCSS = `
  :host {
    display: flex;
    width: 100%;
    height: 100%;
    font-family: InterVariable, Inter, sans-serif;
  }
  group-sidebar {
    width: 240px;
    flex-shrink: 0;
    height: 100%;
  }
  .main {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    height: 100%;
  }
  .top-bar {
    display: flex;
    gap: 0;
    background: #181825;
    border-bottom: 1px solid #313244;
    min-height: 32px;
    align-items: stretch;
    flex-shrink: 0;
  }
  .sidebar-toggle {
    width: 32px;
    height: 32px;
    background: none;
    border: none;
    color: #6c7086;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    padding: 0;
  }
  .sidebar-toggle:hover {
    color: #cdd6f4;
    background: #1e1e2e;
  }
  .sidebar-toggle svg {
    width: 18px;
    height: 18px;
  }
  group-sidebar.hidden {
    display: none;
  }
  .tab-btn {
    padding: 6px 16px;
    background: none;
    border: none;
    color: #6c7086;
    font-size: 13px;
    cursor: pointer;
    border-bottom: 2px solid transparent;
    font-family: inherit;
  }
  .tab-btn:hover {
    color: #cdd6f4;
    background: #1e1e2e;
  }
  .tab-btn.active {
    color: #cdd6f4;
    border-bottom-color: #89b4fa;
  }
  .editor-container {
    flex: 1;
    min-height: 0;
    position: relative;
  }
  .editor-container > * {
    width: 100%;
    height: 100%;
  }
  .empty-state {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    color: #6c7086;
    font-size: 14px;
  }
`;

class RhizomeApp extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._currentHandle = null;
    this._currentPlugin = null;
    this._currentPluginName = null;
    this._lastPluginChoice = {};
    this._docStashes = new Map();
    // docUrl -> { wrap: div, instances: Map(name -> el), activeEl: el, tagNames: Map(name -> tagName) }
    this._docViews = new Map();
  }

  connectedCallback() {
    const style = document.createElement('style');
    style.textContent = appCSS;
    this.shadowRoot.appendChild(style);

    const sidebar = document.createElement('group-sidebar');
    this.shadowRoot.appendChild(sidebar);

    const main = document.createElement('div');
    main.className = 'main';
    main.innerHTML = `
      <div class="top-bar">
        <button class="sidebar-toggle" title="Toggle sidebar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2"/>
            <line x1="9" y1="3" x2="9" y2="21"/>
          </svg>
        </button>
      </div>
      <div class="editor-container">
        <div class="empty-state">Select a document</div>
      </div>
    `;
    this.shadowRoot.appendChild(main);

    this._topBar = main.querySelector('.top-bar');
    this._container = main.querySelector('.editor-container');

    main.querySelector('.sidebar-toggle').addEventListener('click', () => {
      sidebar.classList.toggle('hidden');
    });

    this.shadowRoot.addEventListener('doc-select', e => this._onDocSelect(e));
    this.shadowRoot.addEventListener('plugins-reloaded', () => {
      if (this._currentHandle) this._onDocSelect({ detail: { handle: this._currentHandle, Automerge: this._Automerge, repo: this._repo, groupUrl: this._groupUrl } });
    });

    this._topBar.addEventListener('click', e => {
      const btn = e.target.closest('.tab-btn');
      if (!btn) return;
      const name = btn.dataset.pluginName;
      if (name && name !== this._currentPluginName) {
        this._activatePlugin(name);
      }
    });
  }

  _onDocSelect(e) {
    const { handle, Automerge, repo, groupUrl } = e.detail;
    this._Automerge = Automerge;
    this._repo = repo;
    this._groupUrl = groupUrl || null;

    const doc = handle.doc();
    const doctype = doc?.__doctype || null;
    const plugins = getPlugins(doctype);

    this._availablePlugins = plugins;
    this._renderTabs(plugins);

    // Hide current doc's wrap and empty state
    this._container.querySelector('.empty-state')?.remove();
    if (this._currentHandle) {
      const prev = this._docViews.get(this._currentHandle.url);
      if (prev) prev.wrap.style.display = 'none';
    }

    this._currentHandle = handle;
    const docUrl = handle.url;

    if (plugins.length === 0) {
      this._container.querySelectorAll('.doc-wrap').forEach(w => w.style.display = 'none');
      const empty = this._container.querySelector('.empty-state') || Object.assign(document.createElement('div'), { className: 'empty-state', textContent: 'No plugins available' });
      this._container.appendChild(empty);
      empty.style.display = '';
      this._currentPlugin = null;
      this._currentPluginName = null;
      return;
    }

    const isNew = !this._docViews.has(docUrl);
    const pluginsChanged = !isNew && (() => {
      const prev = this._docViews.get(docUrl);
      return plugins.some(p => prev.tagNames.get(p.name) !== p.tagName);
    })();

    if (isNew || pluginsChanged) {
      // Tear down old wrap if plugins changed (new version loaded)
      if (pluginsChanged) {
        const old = this._docViews.get(docUrl);
        if (old) {
          for (const el of old.instances.values()) {
            if (typeof el.close === 'function') el.close();
          }
          old.wrap.remove();
        }
        this._docViews.delete(docUrl);
      }
      // Create wrap and eagerly instantiate all plugin tabs
      if (!this._docStashes.has(docUrl)) this._docStashes.set(docUrl, {});
      const stash = this._docStashes.get(docUrl);
      const wrap = document.createElement('div');
      wrap.className = 'doc-wrap';
      wrap.style.cssText = 'display:flex;flex-direction:column;width:100%;height:100%;position:relative';
      const instances = new Map();
      const tagNames = new Map();
      for (const entry of plugins) {
        tagNames.set(entry.name, entry.tagName);
        customElements.whenDefined(entry.tagName).then(() => {
          const el = document.createElement(entry.tagName);
          el.style.display = 'none';
          wrap.appendChild(el);
          instances.set(entry.name, el);
          if (typeof el.open === 'function') {
            el.open(handle, { Automerge, repo, groupUrl: groupUrl || null, openDoc: (url, gUrl) => this._openDoc(url, gUrl), stash });
          }
        });
      }
      this._container.appendChild(wrap);
      this._docViews.set(docUrl, { wrap, instances, tagNames, activeName: null });
    } else {
      // Show existing wrap
      this._docViews.get(docUrl).wrap.style.display = '';
    }

    const lastChoice = this._lastPluginChoice[doctype || '__none'];
    const defaultPlugin = lastChoice && plugins.find(p => p.name === lastChoice)
      ? lastChoice
      : plugins[0].name;

    this._activatePlugin(defaultPlugin);
  }

  _renderTabs(plugins) {
    this._topBar.querySelectorAll('.tab-btn').forEach(b => b.remove());
    for (const p of plugins) {
      const btn = document.createElement('button');
      btn.className = 'tab-btn';
      btn.dataset.pluginName = p.name;
      btn.textContent = p.name;
      this._topBar.appendChild(btn);
    }
  }

  async _openDoc(url, groupUrl) {
    const sidebar = this.shadowRoot.querySelector('group-sidebar');
    if (sidebar) sidebar.openDoc(url, groupUrl);
  }

  async _activatePlugin(name) {
    const docUrl = this._currentHandle?.url;
    if (!docUrl) return;
    const view = this._docViews.get(docUrl);
    if (!view) return;

    const entry = this._availablePlugins.find(p => p.name === name);
    if (!entry) return;

    await customElements.whenDefined(entry.tagName);

    // Hide previously active plugin in this doc
    if (view.activeName && view.activeName !== name) {
      const prev = view.instances.get(view.activeName);
      if (prev) prev.style.display = 'none';
    }

    // Show the new one (may not be in instances yet if whenDefined hasn't resolved)
    let el = view.instances.get(name);
    if (el) {
      el.style.display = '';
    }

    view.activeName = name;
    this._currentPlugin = el || null;
    this._currentPluginName = name;

    const doc = this._currentHandle?.doc();
    const doctype = doc?.__doctype || '__none';
    this._lastPluginChoice[doctype] = name;

    for (const btn of this._topBar.querySelectorAll('.tab-btn')) {
      btn.classList.toggle('active', btn.dataset.pluginName === name);
    }
  }
}

customElements.define('rhizome-app', RhizomeApp);

export { RhizomeApp };
