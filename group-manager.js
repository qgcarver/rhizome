import { registerPlugin } from './plugin-registry.js';

class GroupManager extends HTMLElement {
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
        .gm-list { flex:1; overflow:auto; margin-bottom:12px; }
        .gm-entry { display:flex; align-items:center; justify-content:space-between; padding:6px 8px; background:#313244; border-radius:4px; margin-bottom:4px; }
        .gm-entry-info { display:flex; flex-direction:column; gap:2px; min-width:0; flex:1; }
        .gm-entry-name { font-weight:600; cursor:pointer; }
        .gm-entry-name:hover { color:#89b4fa; }
        .gm-entry-meta { font-size:11px; color:#6c7086; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .gm-actions { display:flex; gap:2px; flex-shrink:0; }
        .gm-copy, .gm-rename, .gm-remove { background:none; border:none; cursor:pointer; font-size:14px; padding:2px 6px; }
        .gm-copy, .gm-rename { color:#6c7086; }
        .gm-copy:hover, .gm-rename:hover { color:#89b4fa; }
        .gm-remove { color:#f38ba8; font-size:16px; }
        .gm-remove:hover { color:#eba0ac; }
        .gm-form { display:flex; flex-direction:column; gap:8px; border-top:1px solid #313244; padding-top:12px; }
        .gm-input { background:#313244; border:1px solid #45475a; color:#cdd6f4; padding:6px 8px; border-radius:4px; font-size:13px; }
        .gm-input:focus { outline:none; border-color:#89b4fa; }
        .gm-btn { background:#89b4fa; color:#1e1e2e; border:none; padding:8px 12px; border-radius:4px; cursor:pointer; font-weight:600; font-size:13px; }
        .gm-btn:hover { background:#74c7ec; }
        .gm-empty { color:#6c7086; font-style:italic; padding:8px; }
      </style>
      <div class="gm-list"></div>
      <div class="gm-form">
        <input class="gm-input gm-source" placeholder="Doc name or automerge: URL" />
        <button class="gm-btn gm-add">Add Document</button>
      </div>
    `;

    this._listEl = this.querySelector('.gm-list');
    this._sourceInput = this.querySelector('.gm-source');
    this._addBtn = this.querySelector('.gm-add');

    this._addBtn.addEventListener('click', () => this._addDoc());
    this._sourceInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') this._addDoc();
    });

    this._listEl.addEventListener('click', e => {
      const nameEl = e.target.closest('.gm-entry-name');
      if (nameEl) {
        const entry = nameEl.closest('.gm-entry');
        const url = entry?.dataset.url;
        if (url && this._openDoc) this._openDoc(url, this._groupUrl);
        return;
      }
      const copyBtn = e.target.closest('.gm-copy');
      if (copyBtn) {
        const url = copyBtn.dataset.url;
        navigator.clipboard.writeText(url).then(() => {
          const orig = copyBtn.textContent;
          copyBtn.textContent = '\u2713';
          setTimeout(() => { copyBtn.textContent = orig; }, 1000);
        });
        return;
      }
      const renameBtn = e.target.closest('.gm-rename');
      if (renameBtn) {
        this._renameDoc(+renameBtn.dataset.index);
        return;
      }
      const removeBtn = e.target.closest('.gm-remove');
      if (removeBtn) {
        this._removeDoc(+removeBtn.dataset.index);
      }
    });
  }

  open(handle, opts) {
    this._handle = handle;
    this._repo = opts?.repo || null;
    this._groupUrl = opts?.groupUrl || null;
    this._openDoc = opts?.openDoc || null;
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

  _render() {
    const doc = this._handle?.doc();
    const docs = doc?.docs || [];

    if (docs.length === 0) {
      this._listEl.innerHTML = '<div class="gm-empty">No documents in this group</div>';
      return;
    }

    this._listEl.innerHTML = docs.map((d, i) => `
      <div class="gm-entry" data-url="${esc(d.url)}">
        <div class="gm-entry-info">
          <span class="gm-entry-name">${esc(d.name)}</span>
          <span class="gm-entry-meta">${esc(d.url)}</span>
        </div>
        <div class="gm-actions">
          <button class="gm-rename" data-index="${i}" title="Rename">\u270E</button>
          <button class="gm-copy" data-url="${esc(d.url)}" title="Copy URL">\u2398</button>
          <button class="gm-remove" data-index="${i}" title="Remove">&times;</button>
        </div>
      </div>
    `).join('');
  }

  async _addDoc() {
    const source = this._sourceInput.value.trim();
    if (!source) return;

    if (source.startsWith('automerge:')) {
      let docName = 'Untitled';
      if (this._repo) {
        try {
          const handle = await this._repo.find(source);
          const doc = handle.doc();
          docName = doc?.name || doc?.__doctype || 'Untitled';
        } catch (e) { /* use default name */ }
      }
      this._handle.change(d => {
        if (!d.docs) d.docs = [];
        d.docs.push({ name: docName, url: source });
      });
    } else {
      const docName = source || 'Untitled';
      const docHandle = this._repo.create();
      this._handle.change(d => {
        if (!d.docs) d.docs = [];
        d.docs.push({ name: docName, url: docHandle.url });
      });
    }

    this._sourceInput.value = '';
  }

  _renameDoc(idx) {
    const doc = this._handle?.doc();
    const docs = doc?.docs || [];
    if (idx < 0 || idx >= docs.length) return;
    const newName = prompt('Rename document:', docs[idx].name);
    if (newName === null || newName.trim() === '') return;
    this._handle.change(d => {
      d.docs[idx].name = newName.trim();
    });
  }

  _removeDoc(idx) {
    this._handle.change(d => {
      if (d.docs && idx >= 0 && idx < d.docs.length) {
        d.docs.splice(idx, 1);
      }
    });
  }
}

function esc(s) {
  if (!s) return '';
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

customElements.define('group-manager', GroupManager);
registerPlugin('group', 'Group', 'group-manager');
