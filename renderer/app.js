const state = {
  files: [],
  activeFile: null,
  presets: [],
  currentSkin: null,
  customColors: [],
  scope: 'all',
  selectedIds: [],
  savedPath: null
};

const MAX_CUSTOM_COLORS = 10;
const $ = (id) => document.getElementById(id);

async function init() {
  state.presets = await window.api.getPresets();
  const oceanBlue = state.presets.find(p => p.id === 'ocean-blue');
  state.customColors = oceanBlue ? [...oceanBlue.colors] : [
    '#0059FF', '#38A1FF', '#00CFD4', '#916EFA', '#052A73',
    '#34BA7B', '#B6D70F', '#FAB426', '#FF6D25', '#FB4040'
  ];
  renderPresets();
  renderCustomColors();
  // 默认选中商业蓝
  if (oceanBlue) selectSkin(oceanBlue);
  bindEvents();
}

function bindEvents() {
  // 上传按钮
  $('dropZone').addEventListener('click', handleUpload);

  // 全局拖拽
  document.addEventListener('dragover', (e) => {
    e.preventDefault();
    $('dragOverlay').style.display = 'flex';
  });
  document.addEventListener('dragleave', (e) => {
    if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
      $('dragOverlay').style.display = 'none';
    }
  });
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    $('dragOverlay').style.display = 'none';
    const files = [...e.dataTransfer.files].map(f => f.path);
    if (files.length) loadFiles(files);
  });

  // 上传按钮拖拽高亮
  const dz = $('dropZone');
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('drag-over');
    const files = [...e.dataTransfer.files].map(f => f.path);
    if (files.length) loadFiles(files);
  });

  $('btnClearFiles').addEventListener('click', clearFiles);

  // 范围切换
  document.querySelectorAll('.scope-pills .pill').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.scope-pills .pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.scope = btn.dataset.scope;
      state.selectedIds = [];
      renderChartTree();
      updateExportButton();
    });
  });

  // 自定义配色
  $('btnApplyCustom').addEventListener('click', applyCustomSkin);

  // 导出
  $('btnApplySkin').addEventListener('click', applySkin);
  $('btnOpenFolder').addEventListener('click', () => {
    if (state.savedPath) window.api.openInFinder(state.savedPath);
  });
}

async function handleUpload() {
  const paths = await window.api.openFile();
  if (paths && paths.length) await loadFiles(paths);
}

async function loadFiles(paths) {
  showLoading('正在解析文档...');
  for (const filePath of paths) {
    try {
      const result = await window.api.parseFile(filePath);
      if (result.success) {
        const existing = state.files.find(f => f.path === filePath);
        if (existing) existing.info = result.data;
        else state.files.push({ path: filePath, info: result.data });
      } else {
        alert(`解析文件失败: ${result.error}`);
      }
    } catch (err) {
      alert(`解析文件出错: ${err.message}`);
    }
  }
  hideLoading();

  if (state.files.length > 0) {
    $('sidebarFiles').style.display = 'flex';
    $('sidebarCharts').style.display = 'flex';
    $('sidebarFooter').style.display = 'none';
    if (!state.activeFile) state.activeFile = state.files[0].path;
    renderFileList();
    renderChartTree();
  }
  updateExportButton();
}

function clearFiles() {
  state.files = [];
  state.activeFile = null;
  state.selectedIds = [];
  $('sidebarFiles').style.display = 'none';
  $('sidebarCharts').style.display = 'none';
  $('sidebarFooter').style.display = 'block';
  $('resultSection').style.display = 'none';
  updateExportButton();
}

function removeFile(filePath) {
  state.files = state.files.filter(f => f.path !== filePath);
  if (state.activeFile === filePath) {
    state.activeFile = state.files[0]?.path || null;
    state.selectedIds = [];
  }
  if (state.files.length === 0) clearFiles();
  else { renderFileList(); renderChartTree(); }
  updateExportButton();
}

function renderFileList() {
  const container = $('fileItems');
  container.innerHTML = state.files.map(f => {
    const info = f.info;
    const isActive = f.path === state.activeFile;
    return `
      <div class="file-item ${isActive ? 'active' : ''}" data-path="${f.path}">
        <span class="file-icon">${info.format.icon}</span>
        <div class="file-info">
          <div class="file-name">${info.fileName}</div>
          <div class="file-meta">${info.chartCount}图 · ${info.pageCount}页</div>
        </div>
        <button class="file-remove" data-path="${f.path}" title="移除">×</button>
      </div>
    `;
  }).join('');

  container.querySelectorAll('.file-item').forEach(item => {
    item.addEventListener('click', (e) => {
      if (e.target.classList.contains('file-remove')) return;
      state.activeFile = item.dataset.path;
      state.selectedIds = [];
      renderFileList();
      renderChartTree();
    });
  });
  container.querySelectorAll('.file-remove').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeFile(btn.dataset.path);
    });
  });
}

function renderChartTree() {
  if (!state.activeFile) { $('sidebarCharts').style.display = 'none'; return; }
  const file = state.files.find(f => f.path === state.activeFile);
  if (!file) return;

  const { pages, charts } = file.info;
  const tree = $('chartTree');

  if (charts.length === 0) {
    tree.innerHTML = `<div class="tree-empty"><div class="empty-icon">📭</div>未检测到图表</div>`;
    return;
  }

  let html = '';
  for (const page of pages) {
    const pageCharts = charts.filter(c => c.pageId === page.id);
    if (pageCharts.length === 0 && state.scope !== 'pages') continue;
    const pageChecked = state.scope === 'pages' && state.selectedIds.includes(page.id);

    html += `<div class="page-group">`;
    html += `<div class="page-header" data-page-id="${page.id}">`;
    if (state.scope === 'pages') {
      html += `<input type="checkbox" class="page-checkbox" ${pageChecked ? 'checked' : ''} style="accent-color:#000">`;
    }
    html += `<span>📄 ${page.name}</span>`;
    html += `<span class="page-badge">${pageCharts.length}</span>`;
    html += `</div>`;

    for (const chart of pageCharts) {
      const checked = state.scope === 'selected' && state.selectedIds.includes(chart.id);
      html += `<div class="chart-item ${checked ? 'selected' : ''}" data-chart-id="${chart.id}">`;
      if (state.scope === 'selected') {
        html += `<input type="checkbox" class="chart-checkbox" ${checked ? 'checked' : ''} style="accent-color:#000">`;
      }
      html += `<span>📊 ${chart.title || '未命名'}</span>`;
      html += `<span class="chart-type">${chart.type}</span>`;
      if (chart.seriesCount > 0) html += `<span class="chart-series">${chart.seriesCount}系列</span>`;
      html += `</div>`;
    }
    html += `</div>`;
  }

  tree.innerHTML = html;

  if (state.scope === 'pages') {
    tree.querySelectorAll('.page-checkbox').forEach(cb => {
      cb.addEventListener('change', () => {
        const pageId = cb.closest('.page-header').dataset.pageId;
        if (cb.checked) {
          if (!state.selectedIds.includes(pageId)) state.selectedIds.push(pageId);
        } else {
          state.selectedIds = state.selectedIds.filter(id => id !== pageId);
        }
        updateExportButton();
      });
    });
  }
  if (state.scope === 'selected') {
    tree.querySelectorAll('.chart-checkbox').forEach(cb => {
      cb.addEventListener('change', (e) => { e.stopPropagation(); updateSelectedIds(); });
    });
    tree.querySelectorAll('.chart-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.classList.contains('chart-checkbox')) return;
        const cb = item.querySelector('.chart-checkbox');
        cb.checked = !cb.checked;
        item.classList.toggle('selected', cb.checked);
        updateSelectedIds();
      });
    });
  }
}

function updateSelectedIds() {
  state.selectedIds = [];
  document.querySelectorAll('.chart-checkbox:checked').forEach(cb => {
    state.selectedIds.push(cb.closest('.chart-item').dataset.chartId);
  });
  document.querySelectorAll('.chart-item').forEach(item => {
    const cb = item.querySelector('.chart-checkbox');
    item.classList.toggle('selected', cb && cb.checked);
  });
  updateExportButton();
}

function presetCardHtml(preset) {
  return `
    <div class="preset-colors">
      ${preset.colors.map(c => `<div class="preset-color-swatch" style="background:${c}" title="${c}"></div>`).join('')}
    </div>
    <div class="preset-info">
      <div class="preset-name">${preset.name}</div>
      <div class="preset-desc">${preset.description || ''}</div>
    </div>`;
}

function renderPresets() {
  const grid = $('presetGrid');
  grid.innerHTML = state.presets
    .map(p => `
      <div class="preset-card" data-preset-id="${p.id}">
        ${presetCardHtml(p)}
      </div>`)
    .join('');

  grid.querySelectorAll('.preset-card').forEach(card => {
    const preset = state.presets.find(p => p.id === card.dataset.presetId);
    if (preset) card.addEventListener('click', () => selectSkin(preset));
  });
}

function selectSkin(skin) {
  state.currentSkin = skin;
  document.querySelectorAll('.preset-card').forEach(c => c.classList.remove('active'));
  const card = document.querySelector(`.preset-card[data-preset-id="${skin.id}"]`);
  if (card) card.classList.add('active');

  $('currentSkinSection').style.display = 'block';
  $('currentSkinName').textContent = skin.name || '自定义配色';
  $('colorPreviewBar').innerHTML = (skin.colors || skin).map(c =>
    `<div class="swatch" style="background:${c}" title="${c}"></div>`
  ).join('');

  updateExportButton();
}

function renderCustomColors() {
  const container = $('customColors');
  let html = state.customColors.map((c, i) => `
    <div class="color-swatch" style="background:${c}" data-index="${i}" title="${c}">
      <input type="color" class="color-input-overlay" value="${c}" data-index="${i}">
      <span class="remove-color" data-index="${i}"><img src="../assets/IconFridayClose.svg" alt="删除"></span>
    </div>
  `).join('');

  if (state.customColors.length < MAX_CUSTOM_COLORS) {
    html += `<div class="color-add" id="colorAddBtn" title="添加颜色">
      <img src="../assets/IconFridayAdd.svg" alt="添加">
      <input type="color" class="color-input-overlay" value="#3B82F6">
    </div>`;
  }

  container.innerHTML = html;

  // 色块编辑
  container.querySelectorAll('.color-swatch .color-input-overlay').forEach(input => {
    input.addEventListener('input', () => {
      const index = parseInt(input.dataset.index);
      state.customColors[index] = input.value;
      input.closest('.color-swatch').style.background = input.value;
    });
    input.addEventListener('change', () => {
      renderCustomColors();
    });
  });

  // 删除
  container.querySelectorAll('.remove-color').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.customColors.length <= 2) { alert('至少保留2个颜色'); return; }
      state.customColors.splice(parseInt(btn.dataset.index), 1);
      renderCustomColors();
    });
  });

  // 添加
  const addInput = container.querySelector('.color-add .color-input-overlay');
  if (addInput) {
    addInput.addEventListener('change', () => {
      if (state.customColors.length < MAX_CUSTOM_COLORS) {
        state.customColors.push(addInput.value);
        renderCustomColors();
      }
    });
  }
}

function applyCustomSkin() {
  if (state.customColors.length < 2) { alert('至少需要2个颜色'); return; }
  const skin = {
    id: 'custom', name: '自定义配色',
    colors: [...state.customColors],
    textColor: '#1A1A1A', bgColor: '#FFFFFF'
  };
  document.querySelectorAll('.preset-card').forEach(c => c.classList.remove('active'));
  selectSkin(skin);
}

async function applySkin() {
  if (!state.activeFile || !state.currentSkin) return;
  if (state.scope !== 'all' && state.selectedIds.length === 0) {
    alert('请先选择要换肤的页面或图表');
    return;
  }

  showLoading('正在换肤处理...');
  try {
    const result = await window.api.applySkin({
      filePath: state.activeFile,
      skin: state.currentSkin,
      scope: state.scope,
      selectedIds: state.selectedIds
    });
    hideLoading();
    if (result.canceled) return;
    if (result.success) {
      state.savedPath = result.savedPath;
      $('resultSection').style.display = 'flex';
      $('resultDetail').textContent =
        `已修改 ${result.stats.chartsModified} 个图表` +
        (result.stats.themeModified ? '，主题色已同步' : '') +
        ` · ${result.savedPath.split('/').pop()}`;
    } else {
      alert(`换肤失败: ${result.error}`);
    }
  } catch (err) {
    hideLoading();
    alert(`换肤出错: ${err.message}`);
  }
}

function updateExportButton() {
  const btn = $('btnApplySkin');
  const hint = $('actionHint');
  const hasFile = !!state.activeFile;
  const hasSkin = !!state.currentSkin;
  const hasSelection = state.scope === 'all' || state.selectedIds.length > 0;

  if (!hasFile) { btn.disabled = true; hint.textContent = '请先添加文件'; }
  else if (!hasSkin) { btn.disabled = true; hint.textContent = '请选择配色方案'; }
  else if (!hasSelection) { btn.disabled = true; hint.textContent = '请选择换肤范围'; }
  else {
    btn.disabled = false;
    const file = state.files.find(f => f.path === state.activeFile);
    const chartCount = file?.info.chartCount || 0;
    if (state.scope === 'all') hint.textContent = `将对全部 ${chartCount} 个图表换肤并导出`;
    else hint.textContent = `将对选中的 ${state.selectedIds.length} 项换肤并导出`;
  }
}

function showLoading(text) {
  $('loadingText').textContent = text || '处理中...';
  $('loadingOverlay').style.display = 'flex';
}
function hideLoading() { $('loadingOverlay').style.display = 'none'; }

init();
