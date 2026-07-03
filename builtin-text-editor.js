export default { __doctype: 'string', name: 'Text', doctype: 'string', _styles: {
  main: [
    {selector:':host', body:'display:flex;width:100%;height:100%'},
    {selector:'.shell', body:'display:flex;width:100%;height:100%;overflow:auto;background:#1e1e2e;color:#cdd6f4;font-family:monospace;font-size:14px;outline:none;cursor:text'},
    {selector:'.gutter', body:'min-width:40px;padding:4px 8px 4px 4px;text-align:right;color:#6c7086;border-right:1px solid #313244;user-select:none;position:sticky;left:0'},
    {selector:'.lines', body:'flex:1;padding:4px 0 4px 8px;white-space:pre'},
    {selector:'.gutter-line', body:'line-height:1.4em'},
    {selector:'.line-row', body:'min-height:1.4em;line-height:1.4em'},
    {selector:'.current-line', body:'background:#313244'},
    {selector:'.cursor', body:'animation:blink 1s step-end infinite;background:#89b4fa;color:#1e1e2e;display:inline-block;min-width:0.6em;text-align:center'},
    {selector:'.cursor-char', body:'background:#89b4fa;color:#1e1e2e'},
    {selector:'.sel', body:'background:#45475a'},
    {selector:'@keyframes blink', body:'0%,100% { opacity:1 } 50% { opacity:0 }'}
  ]
}, _elements: {
  shell: {type:'div', classes:['shell'], attrs:{tabindex:'0'}, children:[
    {type:'div', classes:['gutter']},
    {type:'div', classes:['lines']}
  ]}
}, content: `return class extends BaseElement {
  constructor() {
    super();
    this._Automerge = null;
    this._pos = 0;
    this._sel = null;
    this._focused = false;
  }

  connectedCallback() {
    this.attachShadow({ mode: 'open' });
    this.$.append(this.defStyleEl('main'), this.defEl('shell'));
    const shell = this.$.querySelector('.shell');
    shell.addEventListener('focus', () => { this._focused = true; this.render(); });
    shell.addEventListener('blur', () => { this._focused = false; this.render(); });
    shell.addEventListener('keydown', e => this._onKey(e));
    shell.addEventListener('mousedown', e => { e.preventDefault(); this._onClick(e); shell.focus(); });
  }

  open(handle, ctx) {
    super.open(handle, ctx);
    this._Automerge = this.Automerge;
    this._pos = 0;
    this._sel = null;
    this._ensureContent();
    this._onChange = () => this.render();
    handle.on('change', this._onChange);
    this.render();
  }

  close() {
    if (this._handle && this._onChange) this._handle.off('change', this._onChange);
    this._onChange = null;
    super.close();
  }

  _getText() {
    const doc = this.doc();
    return doc?.content || '';
  }

  _getLines() { return this._getText().split('\\n'); }

  _posToRowCol(pos, lines) {
    let remaining = pos;
    for (let r = 0; r < lines.length; r++) {
      if (remaining <= lines[r].length) return { row: r, col: remaining };
      remaining -= lines[r].length + 1;
    }
    const last = lines.length - 1;
    return { row: last, col: lines[last].length };
  }

  _rowColToPos(row, col, lines) {
    let pos = 0;
    for (let r = 0; r < row && r < lines.length; r++) pos += lines[r].length + 1;
    pos += Math.min(col, (lines[row] || '').length);
    return pos;
  }

  _clampPos() {
    const text = this._getText();
    this._pos = Math.max(0, Math.min(this._pos, text.length));
  }

  _hasSelection() {
    return this._sel != null && this._sel !== this._pos;
  }

  _selRange() {
    const a = this._sel ?? this._pos, b = this._pos;
    return [Math.min(a, b), Math.max(a, b)];
  }

  _getSelectedText() {
    if (!this._hasSelection()) return '';
    const [start, end] = this._selRange();
    return this._getText().slice(start, end);
  }

  _deleteSelection() {
    if (!this._hasSelection()) return false;
    const [start, end] = this._selRange();
    this._handle.change(d => { this._Automerge.splice(d, ['content'], start, end - start); });
    this._pos = start;
    this._sel = null;
    return true;
  }

  _moveTo(newPos, shift) {
    if (shift) {
      if (this._sel == null) this._sel = this._pos;
    } else {
      this._sel = null;
    }
    this._pos = newPos;
  }

  _ensureContent() {
    if (!this._handle) return;
    const doc = this.doc();
    if (doc && doc.content === undefined) {
      this._handle.change(d => { d.content = ''; });
    }
  }

  render() {
    const linesEl = this.$.querySelector('.lines');
    const gutter = this.$.querySelector('.gutter');
    if (!this._handle || !linesEl) return;
    const doc = this.doc();
    if (!doc) { linesEl.textContent = '(loading...)'; return; }
    const lines = this._getLines();
    this._clampPos();
    const { row, col } = this._posToRowCol(this._pos, lines);
    const hasSel = this._hasSelection();
    let selStart, selEnd;
    if (hasSel) [selStart, selEnd] = this._selRange();

    gutter.innerHTML = lines.map((_, i) => '<div class="gutter-line">' + (i + 1) + '</div>').join('');
    linesEl.innerHTML = '';
    let charOfs = 0;
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      const lineStart = charOfs;
      const lineEnd = charOfs + lineText.length;
      const div = document.createElement('div');
      div.className = 'line-row';
      div.dataset.row = i;

      if (i === row && !hasSel) div.classList.add('current-line');

      const lineInSel = hasSel && lineStart <= selEnd && (lineEnd + 1) > selStart;

      if (this._focused && (i === row || lineInSel)) {
        const spans = [];

        if (hasSel) {
          const sFrom = Math.max(0, selStart - lineStart);
          const sTo = Math.min(lineText.length, selEnd - lineStart);
          const selIncludesNewline = selEnd > lineEnd && i < lines.length - 1;

          if (sFrom > 0) spans.push({ text: lineText.slice(0, sFrom), cls: '' });
          if (sTo > sFrom) spans.push({ text: lineText.slice(sFrom, sTo), cls: 'sel' });
          else if (sFrom === sTo && selIncludesNewline && lineText.length === 0) spans.push({ text: ' ', cls: 'sel' });
          if (sTo < lineText.length) spans.push({ text: lineText.slice(sTo), cls: '' });
          if (selIncludesNewline) spans.push({ text: ' ', cls: 'sel' });
          if (spans.length === 0) spans.push({ text: lineText || ' ', cls: '' });
        } else {
          const before = lineText.slice(0, col);
          const at = lineText[col];
          const after = lineText.slice(col + (at ? 1 : 0));
          if (before) spans.push({ text: before, cls: '' });
          spans.push({ text: at || ' ', cls: 'cursor' });
          if (after) spans.push({ text: after, cls: '' });
        }

        for (const sp of spans) {
          const s = document.createElement('span');
          if (sp.cls) s.className = sp.cls;
          s.textContent = sp.text;
          div.appendChild(s);
        }
      } else {
        div.textContent = lineText || ' ';
      }

      linesEl.appendChild(div);
      charOfs = lineEnd + 1;
    }
  }

  _onKey(e) {
    if (!this._handle) return;
    this._ensureContent();
    const text = this._getText();
    const lines = this._getLines();
    const pos = this._pos;
    const { row, col } = this._posToRowCol(pos, lines);
    const line = lines[row];
    const shift = e.shiftKey;

    // Ctrl+A: select all
    if (e.key === 'a' && e.ctrlKey) {
      e.preventDefault();
      this._sel = 0;
      this._pos = text.length;
      this.render(); return;
    }

    // Ctrl+C: copy
    if (e.key === 'c' && e.ctrlKey) {
      e.preventDefault();
      if (this._hasSelection()) navigator.clipboard.writeText(this._getSelectedText());
      return;
    }

    // Ctrl+X: cut
    if (e.key === 'x' && e.ctrlKey) {
      e.preventDefault();
      if (this._hasSelection()) {
        navigator.clipboard.writeText(this._getSelectedText());
        this._deleteSelection();
        this.render();
      }
      return;
    }

    // Ctrl+V: paste
    if (e.key === 'v' && e.ctrlKey) {
      e.preventDefault();
      navigator.clipboard.readText().then(clip => {
        if (!clip) return;
        this._deleteSelection();
        const p = this._pos;
        this._handle.change(d => { this._Automerge.splice(d, ['content'], p, 0, clip); });
        this._pos = p + clip.length;
        this.render();
      });
      return;
    }

    // Ctrl+Shift+K: delete line
    if (e.key === 'K' && e.ctrlKey && e.shiftKey) {
      e.preventDefault();
      this._sel = null;
      const lineStart = this._rowColToPos(row, 0, lines);
      let lineEnd;
      if (row < lines.length - 1) {
        lineEnd = this._rowColToPos(row + 1, 0, lines);
      } else if (row > 0) {
        lineEnd = lineStart + line.length;
        const delStart = lineStart - 1;
        this._handle.change(d => { this._Automerge.splice(d, ['content'], delStart, lineEnd - delStart); });
        this._pos = Math.min(delStart, this._getText().length);
        this.render(); return;
      } else {
        if (line.length > 0) {
          this._handle.change(d => { this._Automerge.splice(d, ['content'], 0, line.length); });
        }
        this._pos = 0; this.render(); return;
      }
      this._handle.change(d => { this._Automerge.splice(d, ['content'], lineStart, lineEnd - lineStart); });
      this._pos = Math.min(lineStart, this._getText().length);
      this.render(); return;
    }

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        if (!shift && this._hasSelection()) { this._pos = this._selRange()[0]; this._sel = null; }
        else this._moveTo(Math.max(0, pos - 1), shift);
        this.render(); return;
      case 'ArrowRight':
        e.preventDefault();
        if (!shift && this._hasSelection()) { this._pos = this._selRange()[1]; this._sel = null; }
        else this._moveTo(Math.min(text.length, pos + 1), shift);
        this.render(); return;
      case 'ArrowUp':
        e.preventDefault();
        if (row > 0) { const newCol = Math.min(col, lines[row - 1].length); this._moveTo(this._rowColToPos(row - 1, newCol, lines), shift); }
        this.render(); return;
      case 'ArrowDown':
        e.preventDefault();
        if (row < lines.length - 1) { const newCol = Math.min(col, lines[row + 1].length); this._moveTo(this._rowColToPos(row + 1, newCol, lines), shift); }
        this.render(); return;
      case 'Home':
        e.preventDefault();
        this._moveTo(this._rowColToPos(row, 0, lines), shift);
        this.render(); return;
      case 'End':
        e.preventDefault();
        this._moveTo(this._rowColToPos(row, line.length, lines), shift);
        this.render(); return;
      case 'Enter':
        e.preventDefault();
        this._deleteSelection();
        this._handle.change(d => { this._Automerge.splice(d, ['content'], this._pos, 0, '\\n'); });
        this._pos = this._pos + 1; this.render(); return;
      case 'Backspace':
        e.preventDefault();
        if (this._deleteSelection()) { this.render(); return; }
        if (pos > 0) { this._handle.change(d => { this._Automerge.splice(d, ['content'], pos - 1, 1); }); this._pos = pos - 1; }
        this.render(); return;
      case 'Delete':
        e.preventDefault();
        if (this._deleteSelection()) { this.render(); return; }
        if (pos < text.length) { this._handle.change(d => { this._Automerge.splice(d, ['content'], pos, 1); }); }
        this.render(); return;
      case 'Tab':
        e.preventDefault();
        this._deleteSelection();
        this._handle.change(d => { this._Automerge.splice(d, ['content'], this._pos, 0, '  '); });
        this._pos = this._pos + 2; this.render(); return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      this._deleteSelection();
      const p = this._pos;
      this._handle.change(d => { this._Automerge.splice(d, ['content'], p, 0, e.key); });
      this._pos = p + 1; this.render();
    }
  }

  _onClick(e) {
    const lineRow = e.target.closest('.line-row');
    if (!lineRow) return;
    const row = parseInt(lineRow.dataset.row, 10);
    if (isNaN(row)) return;
    const lines = this._getLines();
    const rect = lineRow.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const charWidth = 8.4;
    const col = Math.min(Math.round(x / charWidth), (lines[row] || '').length);
    const newPos = this._rowColToPos(row, col, lines);
    this._moveTo(newPos, e.shiftKey);
    this.render();
    this.$.querySelector('.shell').focus();
  }
}` };
