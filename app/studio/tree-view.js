/* 树结构资源视图（科技树 / 技能树 / 发展线）。
 *
 * 格式：.midentree，format=skiman.tree。阶段列 lanes 横排，可选泳道 rows 分带，
 * 节点用 lane + col 定位；连线表示前置/推进关系。纯 SVG 绘制，无外部依赖。
 * 交互：滚轮缩放、拖拽平移、点选节点看详情、双击编辑、增删节点与前置、撤销重做。
 */
(function (root) {
  'use strict';

  const LANE_W = 210, NODE_W = 168, NODE_H = 56, ROW_GAP = 26, PAD = 26;
  const EDGE_KIND = { requires: '前置', leads: '推进', unlocks: '解锁' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  const clone = v => JSON.parse(JSON.stringify(v));

  function mount({ root, data, onChange, onDefinition, symbols }) {
    // 视图接收资源数据和回调。编辑结果通过 onChange 交给工作区，再走统一保存流程。
    let tree = clone(data || {});
    tree.lanes = tree.lanes || [];
    tree.rows = tree.rows || [];
    tree.nodes = tree.nodes || [];
    tree.edges = tree.edges || [];
    tree.view = Object.assign({ zoom: 1 }, tree.view);
    const undo = [], redo = [];
    let selected = null, dragging = null, panning = null, pan = { x: 0, y: 0 };
    const laneIndex = id => Math.max(0, tree.lanes.findIndex(l => l.id === id));
    const rowIndex = id => Math.max(0, tree.rows.findIndex(r => r.id === id));
    const byId = map => id => tree[map].find(item => item.id === id);

    root.innerHTML = `<div class="tree-editor">
      <div class="toolbar">
        <strong id="treeTitle"></strong>
        <button id="treeAddNode" class="primary">＋ 节点</button>
        <button id="treeAddLane">＋ 阶段</button>
        <button id="treeLink">＋ 前置</button>
        <button id="treeDelete">删除节点</button>
        <span class="tree-spacer"></span>
        <button id="treeZoomOut" title="缩小">－</button>
        <button id="treeZoomIn" title="放大">＋</button>
        <button id="treeFit">适应画面</button>
        <button id="treeUndo" title="撤销">撤销</button>
        <button id="treeRedo" title="重做">重做</button>
      </div>
      <p class="muted" id="treeHint">滚轮缩放、拖拽空白平移；点节点看详情，双击节点编辑。</p>
      <div class="tree-stage" id="treeStage"><svg id="treeSvg" xmlns="http://www.w3.org/2000/svg"></svg></div>
      <aside class="tree-detail" id="treeDetail" hidden></aside>
    </div>`;

    const q = id => root.querySelector('#' + id);
    const svg = q('treeSvg');
    const stage = q('treeStage');
    q('treeTitle').textContent = tree.kind === 'tech' ? '科技树 / 市政树' : tree.kind === 'skill' ? '技能树' : '发展线 / 时间线';

    function snapshot() { undo.push(clone(tree)); if (undo.length > 40) undo.shift(); redo.length = 0; }
    function commit() { onChange(JSON.stringify(tree, null, 2)); draw(); }
    function change(fn) { snapshot(); fn(); commit(); }

    /* ---------- 几何 ---------- */
    function rowRange(rowId) {
      const list = tree.nodes.filter(n => (n.row || '') === (rowId || ''));
      const cols = list.map(n => Number(n.col) || 0);
      return { min: cols.length ? Math.min(...cols) : 0, max: cols.length ? Math.max(...cols) : 0 };
    }
    function rowHeight(rowId) {
      const range = rowRange(rowId);
      return (range.max - range.min + 1) * (NODE_H + ROW_GAP);
    }
    function layout() {
      const rows = tree.rows.length ? tree.rows.map(r => r.id) : [''];
      const heights = rows.map(id => rowHeight(id));
      const positions = new Map();
      let y = PAD + 34;
      for (let i = 0; i < rows.length; i++) {
        const rowId = rows[i];
        const range = rowRange(rowId);
        for (const node of tree.nodes.filter(n => (n.row || '') === rowId)) {
          const col = (Number(node.col) || 0) - range.min;
          const x = PAD + 96 + laneIndex(node.lane) * LANE_W;
          positions.set(node.id, { x: x, y: y + col * (NODE_H + ROW_GAP), row: rowId });
        }
        y += heights[i] + (tree.rows.length ? 42 : 0);
      }
      const width = PAD * 2 + 96 + Math.max(1, tree.lanes.length) * LANE_W + 40;
      const height = Math.max(320, y + PAD);
      return { positions, width, height, rows, rowHeights: heights };
    }

    /* ---------- 绘制 ---------- */
    function draw() {
      const { positions, width, height, rows } = layout();
      const zoom = tree.view.zoom || 1;
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('width', Math.round(width * zoom));
      svg.setAttribute('height', Math.round(height * zoom));
      svg.style.transform = `translate(${pan.x}px, ${pan.y}px)`;
      const parts = [];
      parts.push('<defs><marker id="treeArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>');
      // 阶段列背景与标题
      tree.lanes.forEach((lane, i) => {
        const x = PAD + 96 + i * LANE_W - 8;
        parts.push(`<rect class="tree-lane" x="${x}" y="${PAD - 6}" width="${LANE_W - 10}" height="${height - PAD * 2}" rx="10"/>`);
        parts.push(`<text class="tree-lane-name" x="${x + 12}" y="${PAD + 16}">${esc(lane.name || lane.id)}</text>`);
      });
      // 泳道标签
      let bandY = PAD + 34;
      rows.forEach((rowId, index) => {
        const row = tree.rows.find(r => r.id === rowId);
        const h = rowHeight(rowId);
        if (row) {
          parts.push(`<text class="tree-row-name" x="${PAD}" y="${bandY + 4}">${esc(row.name || row.id)}</text>`);
          parts.push(`<line class="tree-row-line" x1="${PAD}" y1="${bandY + 12}" x2="${width - PAD}" y2="${bandY + 12}"/>`);
        }
        if (index < rows.length - 1) {
          parts.push(`<line class="tree-row-sep" x1="${PAD}" y1="${bandY + h + 20}" x2="${width - PAD}" y2="${bandY + h + 20}"/>`);
        }
        bandY += h + (tree.rows.length ? 42 : 0);
      });
      // 连线
      for (const edge of tree.edges) {
        const a = positions.get(edge.from), b = positions.get(edge.to);
        if (!a || !b) continue;
        const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
        const mid = (x1 + x2) / 2;
        parts.push(`<path class="tree-edge ${edge.kind || 'requires'}" d="M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}" marker-end="url(#treeArrow)"><title>${esc(EDGE_KIND[edge.kind || 'requires'])} ${esc(edge.label || '')}</title></path>`);
      }
      // 节点
      for (const node of tree.nodes) {
        const pos = positions.get(node.id);
        if (!pos) continue;
        const active = node.id === selected ? ' selected' : '';
        const draft = writingState(node.status) === '草稿' ? ' draft' : '';
        parts.push(`<g class="tree-node${active}${draft}" data-node="${esc(node.id)}" transform="translate(${pos.x},${pos.y})">`
          + `<rect width="${NODE_W}" height="${NODE_H}" rx="9"/>`
          + `<text class="tree-node-name" x="12" y="23">${esc(node.name || node.id)}</text>`
          + `<text class="tree-node-meta" x="12" y="42">${esc([node.cost ? node.cost : '', node.note || (node.entityId ? '已关联定义' : '')].filter(Boolean).join(' · '))}</text>`
          + `</g>`);
      }
      svg.innerHTML = parts.join('');
      const hint = q('treeHint');
      if (hint) hint.textContent = `${tree.nodes.length} 个节点 · ${tree.edges.length} 条关系 · ${tree.lanes.length} 个阶段`
        + (selected ? ' · 已选：' + (byId('nodes')(selected)?.name || selected) : '');
      svg.querySelectorAll('[data-node]').forEach(el => {
        const id = el.getAttribute('data-node');
        el.addEventListener('click', () => { selected = id; draw(); showDetail(id); });
        el.addEventListener('dblclick', () => editNode(id));
      });
      if (selected) showDetail(selected);
    }

    function showDetail(id) {
      const node = byId('nodes')(id);
      const panel = q('treeDetail');
      if (!panel) return;
      if (!node) { panel.hidden = true; return; }
      const lane = tree.lanes.find(l => l.id === node.lane);
      const row = tree.rows.find(r => r.id === node.row);
      const links = tree.edges.filter(e => e.from === id || e.to === id)
        .map(e => `${e.from === id ? '→ ' : '← '}${(byId('nodes')(e.from === id ? e.to : e.from) || {}).name || '?'}（${EDGE_KIND[e.kind || 'requires']}）`);
      panel.hidden = false;
      panel.innerHTML = `<h3>${esc(node.name || node.id)}</h3>
        <p class="muted">${esc([lane && (lane.name || lane.id), row && (row.name || row.id), node.cost && ('费用 ' + node.cost), writingState(node.status)].filter(Boolean).join(' · ') || '未填阶段')}</p>
        ${node.note ? '<p>' + esc(node.note) + '</p>' : ''}
        ${links.length ? '<ul>' + links.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>' : '<p class="muted">还没有前置关系。</p>'}
        <div class="toolbar"><button id="treeEdit">编辑</button>${node.entityId ? '<button id="treeOpenDef">查阅定义</button>' : ''}</div>`;
      q('treeEdit').onclick = () => editNode(id);
      if (q('treeOpenDef')) q('treeOpenDef').onclick = () => onDefinition && onDefinition(node.entityId);
    }

    /* ---------- 编辑 ---------- */
    function nodeDialog(existing) {
      const node = existing || { id: 'n' + Date.now().toString(36), name: '', lane: (tree.lanes[0] || {}).id || '', row: (tree.rows[0] || {}).id || '', col: 0, status: '草稿', note: '', entityId: '' };
      const laneOpts = tree.lanes.map(l => `<option value="${esc(l.id)}" ${l.id === node.lane ? 'selected' : ''}>${esc(l.name || l.id)}</option>`).join('')
        || '<option value="">（还没有阶段列）</option>';
      const rowOpts = ['<option value="">（不分子类）</option>'].concat(tree.rows.map(r => `<option value="${esc(r.id)}" ${r.id === node.row ? 'selected' : ''}>${esc(r.name || r.id)}</option>`)).join('');
      const defOpts = ['<option value="">（不关联）</option>'].concat((symbols ? symbols() : []).filter(s => !s.ambiguous).map(s => `<option value="${esc(s.id)}" ${s.id === node.entityId ? 'selected' : ''}>${esc(s.title + ' · ' + s.kind)}</option>`)).join('');
      const d = modal(existing ? '编辑节点' : '新增节点', `<form id="treeNodeForm">
        <label>名称<input id="treeNodeName" required maxlength="60" value="${esc(node.name)}"></label>
        <label>阶段列<select id="treeNodeLane">${laneOpts}</select></label>
        <label>泳道<select id="treeNodeRow">${rowOpts}</select></label>
        <label>同阶段内的行（0 起）<input id="treeNodeCol" type="number" min="0" max="400" value="${Number(node.col) || 0}"></label>
        <label>费用 / 数值<input id="treeNodeCost" maxlength="12" value="${esc(node.cost || '')}"></label>
        <label>状态<select id="treeNodeStatus">${stateOptions(node.status)}</select></label>
        <label>说明<input id="treeNodeNote" maxlength="200" value="${esc(node.note || '')}"></label>
        <label>关联定义<select id="treeNodeEntity">${defOpts}</select></label>
        <button class="primary">保存</button></form>`);
      document.querySelector('#treeNodeForm').onsubmit = event => {
        event.preventDefault();
        const next = {
          ...node,
          name: document.querySelector('#treeNodeName').value.trim(),
          lane: document.querySelector('#treeNodeLane').value,
          row: document.querySelector('#treeNodeRow').value,
          col: Number(document.querySelector('#treeNodeCol').value) || 0,
          cost: document.querySelector('#treeNodeCost').value.trim(),
          status: document.querySelector('#treeNodeStatus').value,
          note: document.querySelector('#treeNodeNote').value.trim(),
          entityId: document.querySelector('#treeNodeEntity').value,
        };
        change(() => {
          const index = tree.nodes.findIndex(n => n.id === node.id);
          if (index >= 0) tree.nodes[index] = next; else tree.nodes.push(next);
          selected = next.id;
        });
        d.close();
      };
    }
    function editNode(id) { const node = byId('nodes')(id); if (node) nodeDialog(node); }

    q('treeAddNode').onclick = () => nodeDialog(null);
    q('treeAddLane').onclick = () => {
      const d = modal('新增阶段列', `<form id="treeLaneForm"><label>名称<input id="treeLaneName" required maxlength="40" placeholder="例如：远古时代"></label><button class="primary">添加</button></form>`);
      document.querySelector('#treeLaneForm').onsubmit = event => {
        event.preventDefault();
        const name = document.querySelector('#treeLaneName').value.trim();
        if (!name) return;
        change(() => tree.lanes.push({ id: 'lane' + Date.now().toString(36), name: name }));
        d.close();
      };
    };
    q('treeLink').onclick = () => {
      if (!selected) return toast('先选中作为起点的节点');
      const source = selected;
      const options = tree.nodes.filter(n => n.id !== source).map(n => `<option value="${esc(n.id)}">${esc(n.name || n.id)}</option>`).join('');
      const d = modal('添加前置关系', `<form id="treeLinkForm">
        <p class="muted">起点：${esc((byId('nodes')(source) || {}).name || source)}</p>
        <label>指向<select id="treeLinkTarget">${options}</select></label>
        <label>关系<select id="treeLinkKind"><option value="requires">前置（需要先完成）</option><option value="leads">推进（发展顺序）</option><option value="unlocks">解锁</option></select></label>
        <button class="primary">添加</button></form>`);
      document.querySelector('#treeLinkForm').onsubmit = event => {
        event.preventDefault();
        const to = document.querySelector('#treeLinkTarget').value, kind = document.querySelector('#treeLinkKind').value;
        change(() => tree.edges.push({ id: 'e' + Date.now().toString(36), from: source, to: to, kind: kind, label: '' }));
        d.close();
      };
    };
    q('treeDelete').onclick = () => {
      if (!selected) return toast('先选中节点');
      const id = selected;
      if (!confirm('删除这个节点及其关系？')) return;
      change(() => {
        tree.nodes = tree.nodes.filter(n => n.id !== id);
        tree.edges = tree.edges.filter(e => e.from !== id && e.to !== id);
        selected = null;
      });
    };
    q('treeZoomIn').onclick = () => { tree.view.zoom = Math.min(2.5, (tree.view.zoom || 1) + 0.15); commit(); };
    q('treeZoomOut').onclick = () => { tree.view.zoom = Math.max(0.4, (tree.view.zoom || 1) - 0.15); commit(); };
    q('treeFit').onclick = () => { tree.view.zoom = 1; pan = { x: 0, y: 0 }; commit(); };
    q('treeUndo').onclick = () => { if (!undo.length) return; redo.push(clone(tree)); tree = undo.pop(); selected = null; commit(); };
    q('treeRedo').onclick = () => { if (!redo.length) return; undo.push(clone(tree)); tree = redo.pop(); selected = null; commit(); };

    /* 拖拽平移；滚轮缩放 */
    stage.addEventListener('pointerdown', event => {
      if (event.target.closest('[data-node]')) return;
      panning = { x: event.clientX, y: event.clientY, ox: pan.x, oy: pan.y };
      stage.setPointerCapture(event.pointerId);
    });
    stage.addEventListener('pointermove', event => {
      if (!panning) return;
      pan = { x: panning.ox + (event.clientX - panning.x), y: panning.oy + (event.clientY - panning.y) };
      svg.style.transform = `translate(${pan.x}px, ${pan.y}px)`;
    });
    stage.addEventListener('pointerup', () => { panning = null; });
    stage.addEventListener('wheel', event => {
      event.preventDefault();
      tree.view.zoom = Math.max(0.4, Math.min(2.5, (tree.view.zoom || 1) + (event.deltaY > 0 ? -0.1 : 0.1)));
      commit();
    }, { passive: false });

    draw();
    function destroy() { stage.onpointerdown = stage.onpointermove = stage.onpointerup = stage.onwheel = null; root.innerHTML = ''; }
    return { draw, destroy, get tree() { return tree; }, snapshot, commit };
  }

  root.SkimanTree = { mount: mount };
})(window);
