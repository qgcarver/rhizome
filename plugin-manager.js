import { registerPlugin } from './plugin-registry.js';

class PluginManager extends HTMLElement {
  constructor() {
    super();
    this._handle = null;
    this._onChange = null;
    this._repo = null;
  }

  connectedCallback() {
    this.style.cssText = 'display:flex;flex-direction:column;height:100%;background:#1e1e2e;color:#cdd6f4;font-family:sans-serif;font-size:14px;padding:12px;box-sizing:border-box;overflow:auto;';
    this.innerHTML = `
      <style>
        .pm-list { flex:1; overflow:auto; margin-bottom:12px; }
        .pm-entry { display:flex; align-items:center; justify-content:space-between; padding:6px 8px; background:#313244; border-radius:4px; margin-bottom:4px; }
        .pm-entry-info { display:flex; flex-direction:column; gap:2px; min-width:0; }
        .pm-entry-name { font-weight:600; }
        .pm-entry-meta { font-size:11px; color:#6c7086; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .pm-remove { background:none; border:none; color:#f38ba8; cursor:pointer; font-size:16px; padding:2px 6px; }
        .pm-remove:hover { color:#eba0ac; }
        .pm-form { display:flex; flex-direction:column; gap:8px; border-top:1px solid #313244; padding-top:12px; }
        .pm-input { background:#313244; border:1px solid #45475a; color:#cdd6f4; padding:6px 8px; border-radius:4px; font-size:13px; }
        .pm-input:focus { outline:none; border-color:#89b4fa; }
        .pm-btn { background:#89b4fa; color:#1e1e2e; border:none; padding:8px 12px; border-radius:4px; cursor:pointer; font-weight:600; font-size:13px; }
        .pm-btn:hover { background:#74c7ec; }
        .pm-btn:disabled { opacity:0.5; cursor:default; }
        .pm-status { font-size:12px; min-height:1.4em; }
        .pm-empty { color:#6c7086; font-style:italic; padding:8px; }
        .pm-row { display:flex; gap:8px; }
        .pm-row > .pm-input { flex:1; }
      </style>
      <div class="pm-list"></div>
      <div class="pm-form">
        <input class="pm-input pm-url" placeholder="local: path or automerge: URL" />
        <div class="pm-row">
          <input class="pm-input pm-name" placeholder="Name" />
          <input class="pm-input pm-doctype" placeholder="Doctype (* = any)" />
        </div>
        <button class="pm-btn pm-fetch">Fetch & Add</button>
        <div class="pm-status"></div>
      </div>
    `;

    this._listEl = this.querySelector('.pm-list');
    this._urlInput = this.querySelector('.pm-url');
    this._nameInput = this.querySelector('.pm-name');
    this._doctypeInput = this.querySelector('.pm-doctype');
    this._fetchBtn = this.querySelector('.pm-fetch');
    this._statusEl = this.querySelector('.pm-status');

    this._fetchBtn.addEventListener('click', () => this._fetchAndAdd());

    this._listEl.addEventListener('click', e => {
      const btn = e.target.closest('.pm-remove');
      if (!btn) return;
      const idx = +btn.dataset.index;
      this._removePlugin(idx);
    });
  }

  open(handle, opts) {
    this._handle = handle;
    this._repo = opts?.repo || null;
    this._onChange = () => this._render();
    handle.on('change', this._onChange);
    this._render();
  }

  close() {
    if (this._handle && this._onChange) {
      this._handle.off('change', this._onChange);
    }
    this._handle = null;
    this._onChange = null;
    this._repo = null;
  }

  _sourceType(p) {
    if (p.source?.type) return p.source.type;
    const t = p.templateUrl || p.sourceUrl || p.url || '';
    if (t.startsWith('builtin:')) return 'builtin';
    if (t.startsWith('local:')) return 'local';
    if (t.startsWith('automerge:')) return 'automerge';
    return 'other';
  }

  _render() {
    const doc = this._handle?.doc();
    const plugins = doc?.plugins || [];

    if (plugins.length === 0) {
      this._listEl.innerHTML = '<div class="pm-empty">No plugins registered</div>';
      return;
    }

    const order = ['builtin', 'local', 'automerge', 'other'];
    const labels = { builtin: 'Built-in', local: 'Local', automerge: 'Automerge', other: 'Other' };
    const grouped = {};
    plugins.forEach((p, i) => {
      const type = this._sourceType(p);
      if (!grouped[type]) grouped[type] = [];
      grouped[type].push({ plugin: p, index: i });
    });

    let html = '';
    for (const type of order) {
      const entries = grouped[type];
      if (!entries) continue;
      html += `<div style="font-size:11px;color:#6c7086;padding:8px 8px 4px;text-transform:uppercase;letter-spacing:0.5px;">${esc(labels[type])}</div>`;
      for (const { plugin: p, index: i } of entries) {
        const acts = Array.isArray(p.activations) ? p.activations.join(', ') : (p.activations || p.doctype || '*');
        const src = p.source ? `${p.source.type}:${p.source.name || p.source.path || p.source.url || ''}` : (p.templateUrl || p.sourceUrl || p.url || '');
        html += `<div class="pm-entry"><div class="pm-entry-info"><span class="pm-entry-name">${esc(p.name)}</span><span class="pm-entry-meta">${esc(acts)} &mdash; ${esc(src)}</span></div><button class="pm-remove" data-index="${i}" title="Remove">&times;</button></div>`;
      }
    }
    this._listEl.innerHTML = html;
  }

  async _fetchAndAdd() {
    const input = this._urlInput.value.trim();
    const name = this._nameInput.value.trim();
    const doctype = this._doctypeInput.value.trim();
    const isAutomerge = input.startsWith('automerge:');
    const isLocal = input.startsWith('local:');

    if (!input || !name) {
      this._setStatus('Source and name are required', '#f38ba8');
      return;
    }
    if (!doctype) {
      this._setStatus('Doctype is required (use * for any)', '#f38ba8');
      return;
    }
    if (!isAutomerge && !isLocal) {
      this._setStatus('Source must be a local: path or automerge: URL', '#f38ba8');
      return;
    }

    this._fetchBtn.disabled = true;
    this._setStatus('Adding...', '#a6adc8');

    if (!this._repo) {
      this._setStatus('No repo available', '#f38ba8');
      this._fetchBtn.disabled = false;
      return;
    }

    try {
      let source, url;
      if (isAutomerge) {
        source = { type: 'automerge', url: input };
        url = input;
      } else {
        const path = input.slice('local:'.length);
        const resp = await fetch(`${location.origin}/${path}`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const content = await resp.text();
        const handle = this._repo.create({ __doctype: 'string', content });
        source = { type: 'local', path };
        url = handle.url;
      }

      const activations = doctype.split(',').map(s => s.trim());
      this._handle.change(d => {
        if (!d.plugins) d.plugins = [];
        d.plugins.push({ name, activations, url, source });
      });

      this._urlInput.value = '';
      this._nameInput.value = '';
      this._doctypeInput.value = '';
      this._setStatus('Added!', '#a6e3a1');
    } catch (e) {
      this._setStatus(`Error: ${e.message}`, '#f38ba8');
    } finally {
      this._fetchBtn.disabled = false;
    }
  }

  _removePlugin(idx) {
    this._handle.change(d => {
      if (d.plugins && idx >= 0 && idx < d.plugins.length) {
        d.plugins.splice(idx, 1);
      }
    });
  }

  _setStatus(msg, color) {
    this._statusEl.textContent = msg;
    this._statusEl.style.color = color || '#cdd6f4';
  }
}

function esc(s) {
  if (!s) return '';
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

customElements.define('plugin-manager', PluginManager);
registerPlugin('plugin-registry', 'Plugins', 'plugin-manager');
