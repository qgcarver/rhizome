export default { __doctype: 'string', name: 'JSON', doctype: '*', _styles: {
  main: [
    {selector:':host', body:'display:flex;flex-direction:column;height:100%'},
    {selector:'.shell', body:'display:flex;flex-direction:column;height:100%;overflow:auto;background:#1e1e2e;color:#cdd6f4;font-family:monospace;font-size:13px;padding:16px;box-sizing:border-box'},
    {selector:'.bar', body:'display:flex;gap:8px;padding-bottom:8px;flex-shrink:0'},
    {selector:'button', body:'background:#313244;color:#cdd6f4;border:1px solid #45475a;border-radius:4px;padding:6px 14px;cursor:pointer;font-size:13px'},
    {selector:'.dl-btn', body:'color:#a6e3a1'},
    {selector:'.dl-btn.hidden', body:'display:none'},
    {selector:'.stash-btn', body:'color:#cdd6f4'},
    {selector:'.stash-btn.active', body:'color:#f9e2af'},
    {selector:'.slider', body:'flex:1;accent-color:#89b4fa'},
    {selector:'.slider.hidden', body:'display:none'},
    {selector:'.slider-label', body:'font-size:11px;color:#6c7086;white-space:nowrap;min-width:60px'},
    {selector:'.slider-label.hidden', body:'display:none'},
    {selector:'.out', body:'margin:0;flex:1;overflow:auto'},
    {selector:'.node', body:'padding-left:16px'},
    {selector:'.node.root', body:'padding-left:0'},
    {selector:'.row', body:'line-height:20px;white-space:nowrap'},
    {selector:'.row.compound', body:'cursor:pointer'},
    {selector:'.toggle', body:'user-select:none;display:inline-block;width:14px;text-align:center;color:#6c7086'},
    {selector:'.key', body:'color:#89b4fa'},
    {selector:'.str', body:'color:#a6e3a1'},
    {selector:'.str-formatted', body:'color:#a6e3a1;white-space:pre-wrap;padding:4px 0 4px 16px;line-height:18px'},
    {selector:'.num', body:'color:#fab387'},
    {selector:'.bool', body:'color:#cba6f7'},
    {selector:'.null', body:'color:#6c7086'},
    {selector:'.bracket', body:'color:#6c7086'},
    {selector:'.hidden', body:'display:none'}
  ]
}, _elements: {
  shell: {type:'div', classes:['shell'], children:[
    {type:'div', classes:['bar'], children:[
      {type:'button', classes:['dl-btn','hidden'], children:['Download']},
      {type:'button', classes:['stash-btn'], children:['Stash']},
      {type:'button', classes:['expand-btn'], children:['Expand All']},
      {type:'button', classes:['history-btn'], children:['Load History']},
      {type:'input', classes:['slider','hidden'], attrs:{type:'range', min:'0', value:'0'}},
      {type:'span', classes:['slider-label','hidden']}
    ]},
    {type:'div', classes:['out']}
  ]},
  row: {type:'div', classes:['row']},
  node: {type:'div', classes:['node']},
  toggle: {type:'span', classes:['toggle']},
  key: {type:'span', classes:['key']},
  bracket: {type:'span', classes:['bracket']},
  val: {type:'span'}
}, content: `return class extends BaseElement {
  constructor() {
    super();
    this._heads = [];
    this._historyOpen = false;
    this._scrubbing = false;
    this._viewingStash = false;
  }

  connectedCallback() {
    this.attachShadow({ mode: 'open' });
    this.$.append(this.defStyleEl('main'), this.defEl('shell'));
    this._delegate('click', '.dl-btn', () => this._download());
    this._delegate('click', '.stash-btn', () => this._toggleStash());
    this._delegate('click', '.expand-btn', () => this._toggleAll());
    this._delegate('click', '.history-btn', () => this._toggleHistory());
    this.$.querySelector('.slider').addEventListener('input', () => this._onScrub());
  }

  _delegate(type, selector, fn) {
    this.$.addEventListener(type, e => {
      const m = e.target?.closest?.(selector);
      if (m && this.$.contains(m)) fn.call(m, e);
    });
  }

  _buildEl(desc) {
    if (desc instanceof HTMLElement) return desc;
    if (typeof desc === 'string') return document.createTextNode(desc);
    const el = document.createElement(desc.type || 'div');
    for (const c of (desc.classes || [])) el.classList.add(c);
    for (const [k, v] of Object.entries(desc.attrs || {})) el.setAttribute(k, v);
    for (const ch of (desc.children || [])) {
      if (ch == null || ch === false) continue;
      el.appendChild(this._buildEl(ch));
    }
    return el;
  }

  open(handle, ctx) {
    super.open(handle, ctx);
    this._scrubbing = false;
    this._historyOpen = false;
    this._expandMode = 'restore';
    this._viewingStash = !!this._stash?.viewingStash;
    this.$.querySelector('.slider').classList.add('hidden');
    this.$.querySelector('.slider-label').classList.add('hidden');
    this.$.querySelector('.dl-btn').classList.add('hidden');
    this.$.querySelector('.history-btn').textContent = 'Load History';
    this.$.querySelector('.stash-btn').classList.toggle('active', this._viewingStash);
    this.$.querySelector('.expand-btn').textContent = 'Collapse All';
    this._onChange = () => this.render();
    handle.on('change', this._onChange);
    this.render();
  }

  close() {
    this._heads = [];
    this._historyOpen = false;
    this._scrubbing = false;
    if (this._handle && this._onChange) this._handle.off('change', this._onChange);
    this._onChange = null;
    super.close();
  }

  _toggleStash() {
    this._viewingStash = !this._viewingStash;
    this._stash.viewingStash = this._viewingStash;
    this.$.querySelector('.stash-btn').classList.toggle('active', this._viewingStash);
    this.render();
  }

  _toggleAll() {
    const modes = ['restore', 'collapse', 'expand'];
    const cur = this._expandMode || 'restore';
    const next = modes[(modes.indexOf(cur) + 1) % 3];
    this._expandMode = next;
    const out = this.$.querySelector('.out');
    if (next === 'collapse') {
      out.querySelectorAll('.collapsible').forEach(n => n.classList.add('hidden'));
      out.querySelectorAll('.preview').forEach(p => p.classList.remove('hidden'));
      out.querySelectorAll('.toggle').forEach(t => { if (t.textContent.trim()) t.textContent = '▶'; });
      this.$.querySelector('.expand-btn').textContent = 'Expand All';
    } else if (next === 'expand') {
      out.querySelectorAll('.collapsible').forEach(n => n.classList.remove('hidden'));
      out.querySelectorAll('.preview').forEach(p => p.classList.add('hidden'));
      out.querySelectorAll('.toggle').forEach(t => { if (t.textContent.trim()) t.textContent = '▼'; });
      this.$.querySelector('.expand-btn').textContent = 'Restore';
    } else {
      this._applyStashedState(out);
      this.$.querySelector('.expand-btn').textContent = 'Collapse All';
    }
  }

  _applyStashedState(out) {
    const collapsed = this._stash.collapsed || {};
    out.querySelectorAll('.collapsible').forEach(n => {
      const path = n.dataset.path;
      const hide = collapsed[path] !== false;
      n.classList.toggle('hidden', hide);
      const row = n.previousElementSibling;
      if (row) {
        row.querySelector('.preview')?.classList.toggle('hidden', !hide);
        const t = row.querySelector('.toggle');
        if (t && t.textContent.trim()) t.textContent = hide ? '▶' : '▼';
      }
    });
  }

  _toggleHistory() {
    this._historyOpen = !this._historyOpen;
    if (this._historyOpen) {
      this.$.querySelector('.history-btn').textContent = 'Live';
      this.$.querySelector('.slider').classList.remove('hidden');
      this.$.querySelector('.slider-label').classList.remove('hidden');
      this.$.querySelector('.dl-btn').classList.remove('hidden');
      this._buildHeads();
    } else {
      this.$.querySelector('.history-btn').textContent = 'Load History';
      this.$.querySelector('.slider').classList.add('hidden');
      this.$.querySelector('.slider-label').classList.add('hidden');
      this.$.querySelector('.dl-btn').classList.add('hidden');
      this._scrubbing = false;
      this._heads = [];
      this.render();
    }
  }

  _buildHeads() {
    if (!this._handle) { this._heads = []; return; }
    this._heads = this._handle.history() || [];
    const slider = this.$.querySelector('.slider');
    const max = Math.max(0, this._heads.length - 1);
    slider.max = String(max);
    if (this._stash.JSONHistoryIdx != null && this._stash.JSONHistoryIdx <= max) {
      slider.value = String(this._stash.JSONHistoryIdx);
      this._scrubbing = this._stash.JSONHistoryIdx < max;
    } else {
      slider.value = String(max);
    }
    this._updateLabel();
    this._onScrub();
  }

  _onScrub() {
    const slider = this.$.querySelector('.slider');
    const idx = parseInt(slider.value);
    const max = parseInt(slider.max);
    this._scrubbing = idx < max;
    this._stash.JSONHistoryIdx = idx;
    this._updateLabel();
    if (this._scrubbing) {
      const viewHandle = this._handle.view(this._heads[idx]);
      const doc = viewHandle.doc();
      this._showDoc(doc);
    } else {
      this.render();
    }
  }

  _updateLabel() {
    const slider = this.$.querySelector('.slider');
    const idx = parseInt(slider.value);
    const max = parseInt(slider.max);
    const label = this.$.querySelector('.slider-label');
    if (max === 0) {
      label.textContent = '';
    } else if (idx >= max) {
      label.textContent = 'latest (' + (max + 1) + ' changes)';
    } else {
      label.textContent = (idx + 1) + ' / ' + (max + 1);
    }
  }

  _download() {
    if (!this._handle) return;
    const idx = parseInt(this.$.querySelector('.slider').value);
    const viewHandle = this._handle.view(this._heads[idx]);
    const doc = viewHandle.doc();
    if (!doc) return;
    const json = JSON.stringify(doc, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = (this._handle.url?.replace(/.*:/, '') || 'document') + '.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  _isSmall(val) {
    if (val == null || typeof val !== 'object') return true;
    const entries = Object.entries(val);
    if (entries.length > 4) return false;
    return entries.every(([, v]) => v == null || typeof v !== 'object') &&
      entries.reduce((n, [, v]) => n + (typeof v === 'string' ? v.length : 4), 0) < 80;
  }


  _inlineNode(val) {
    const frag = document.createDocumentFragment();
    const entries = Object.entries(val);
    const isArr = Array.isArray(val);
    const b1 = this.defEl('bracket'); b1.textContent = isArr ? '[' : '{ ';
    frag.appendChild(b1);
    for (let i = 0; i < entries.length; i++) {
      if (i > 0) frag.appendChild(document.createTextNode(', '));
      const [k, v] = entries[i];
      if (!isArr) {
        const keyEl = this.defEl('key'); keyEl.textContent = JSON.stringify(k);
        frag.appendChild(keyEl);
        frag.appendChild(document.createTextNode(': '));
      }
      frag.appendChild(this._valNode(v));
    }
    const b2 = this.defEl('bracket'); b2.textContent = isArr ? ']' : ' }';
    frag.appendChild(b2);
    return frag;
  }

  _valNode(val) {
    const el = this.defEl('val');
    if (val === null) { el.classList.add('null'); el.textContent = 'null'; return el; }
    if (typeof val === 'number') { el.classList.add('num'); el.textContent = String(val); return el; }
    if (typeof val === 'boolean') { el.classList.add('bool'); el.textContent = String(val); return el; }
    if (typeof val === 'object') return this._inlineNode(val);
    el.classList.add('str'); el.textContent = JSON.stringify(val); return el;
  }

  _buildTree(val, isRoot, path) {
    if (!path) path = '';
    if (val == null || typeof val !== 'object' || this._isSmall(val)) {
      const row = this.defEl('row');
      row.appendChild(this._valNode(val));
      return row;
    }

    const collapsed = this._stash.collapsed || {};
    const entries = Object.entries(val);
    const isArr = Array.isArray(val);
    const node = this.defEl('node');
    if (isRoot) node.classList.add('root');

    for (const [key, child] of entries) {
      const childPath = path ? path + '.' + key : key;
      const isCompound = child != null && typeof child === 'object' && !this._isSmall(child);
      const row = this.defEl('row');
      if (isCompound) row.classList.add('compound');

      const toggle = this.defEl('toggle');
      const keyEl = this.defEl('key');
      keyEl.textContent = isArr ? key : JSON.stringify(key);

      if (isCompound) {
        const hide = collapsed[childPath] !== false;
        toggle.textContent = hide ? '▶' : '▼';
        row.append(toggle, keyEl);

        const bracket = this.defEl('bracket');
        const keys = Object.keys(child);
        const len = keys.length;
        const sorted = [...keys].sort((a, b) => {
          const ao = child[a] != null && typeof child[a] === 'object' ? 1 : 0;
          const bo = child[b] != null && typeof child[b] === 'object' ? 1 : 0;
          return ao - bo;
        });
        const preview = Array.isArray(child)
          ? sorted.slice(0, 3).map(i => { const e = child[i]; return e != null && typeof e === 'object' ? (Array.isArray(e) ? '[]' : '{}') : JSON.stringify(e); }).join(', ')
          : sorted.slice(0, 3).map(k => { const e = child[k]; return e != null && typeof e === 'object' ? k : k + ': ' + JSON.stringify(e); }).join(', ');
        const ellip = len > 3 ? ', …' : '';
        const sizeStr = Array.isArray(child) ? '[' + len + ']' : '{' + len + '}';
        let previewInner = preview + ellip;
        if (previewInner.length > 40) previewInner = previewInner.slice(0, 37) + '…';
        const previewStr = Array.isArray(child) ? '[' + previewInner + ']' : '{' + previewInner + '}';
        bracket.textContent = ': ' + sizeStr;
        row.append(bracket);
        const previewSpan = this._buildEl({type:'span', classes:['bracket', 'preview'].concat(hide ? [] : ['hidden']), children:[previewStr]});
        row.appendChild(previewSpan);

        const childNode = this._buildTree(child, false, childPath);
        childNode.classList.add('collapsible');
        childNode.dataset.path = childPath;
        if (hide) childNode.classList.add('hidden');
        node.appendChild(row);
        node.appendChild(childNode);

        row.addEventListener('click', (e) => {
          e.stopPropagation();
          const nowCollapsed = childNode.classList.toggle('hidden');
          previewSpan.classList.toggle('hidden', !nowCollapsed);
          row.querySelector('.toggle').textContent = nowCollapsed ? '▶' : '▼';
          if (!this._stash.collapsed) this._stash.collapsed = {};
          this._stash.collapsed[childPath] = nowCollapsed;
        });
      } else if (typeof child === 'string' && child.includes('\\n')) {
        const hide = collapsed[childPath] !== false;
        toggle.textContent = hide ? '▶' : '▼';
        row.append(toggle, keyEl);
        row.appendChild(document.createTextNode(': '));
        const str = this._buildEl({type:'span', classes:['str', 'preview'].concat(hide ? [] : ['hidden']), children:[JSON.stringify(child)]});
        const pre = this._buildEl({type:'div', classes:['str-formatted', 'collapsible'].concat(hide ? ['hidden'] : []), children:[child]});
        pre.dataset.path = childPath;
        row.appendChild(str);
        node.appendChild(row);
        node.appendChild(pre);
        row.classList.add('compound');
        row.addEventListener('click', (e) => {
          e.stopPropagation();
          const nowCollapsed = pre.classList.toggle('hidden');
          str.classList.toggle('hidden', !nowCollapsed);
          row.querySelector('.toggle').textContent = nowCollapsed ? '▶' : '▼';
          if (!this._stash.collapsed) this._stash.collapsed = {};
          this._stash.collapsed[childPath] = nowCollapsed;
        });
      } else {
        toggle.textContent = ' ';
        row.append(toggle, keyEl);
        row.appendChild(document.createTextNode(': '));
        row.appendChild(this._valNode(child));
        node.appendChild(row);
      }
    }
    return node;
  }

  _showDoc(doc) {
    const out = this.$.querySelector('.out');
    out.replaceChildren();
    if (!doc) { out.textContent = '(loading...)'; return; }
    out.appendChild(this._buildTree(doc, true));
  }

  render() {
    const out = this.$.querySelector('.out');
    if (!this._handle || !out) return;
    if (this._scrubbing) return;
    const doc = this._viewingStash ? this._stash : this._handle.doc();
    this._showDoc(doc);
  }
}` };