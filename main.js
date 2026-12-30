const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { parseDocument, applySkinToCharts } = require('./core/documentEngine');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 800,
    minHeight: 600,
    maxWidth: 1600,
    maxHeight: 1200,
    title: app.getName(),
    backgroundColor: '#EDEDF0',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'https://owlling.com/') {
      shell.openExternal('https://owlling.com/').catch(err => console.warn('无法打开 owlling 网站：', err.message));
    }
    return { action: 'deny' };
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('dialog:openFile', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '办公文档', extensions: ['pptx', 'docx', 'xlsx', 'numbers', 'pages', 'key'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  });
  if (result.canceled) return [];
  return result.filePaths;
});

ipcMain.handle('file:parse', async (event, filePath) => {
  try {
    const data = fs.readFileSync(filePath);
    const docInfo = await parseDocument(data, filePath);
    return { success: true, data: docInfo };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('file:applySkin', async (event, { filePath, skin, scope, selectedIds }) => {
  try {
    const data = fs.readFileSync(filePath);
    const result = await applySkinToCharts(data, filePath, skin, scope, selectedIds);

    const ext = path.extname(filePath);
    const baseName = path.basename(filePath, ext);
    const dir = path.dirname(filePath);
    const defaultName = `${baseName}_skinned${ext}`;

    const saveResult = await dialog.showSaveDialog(mainWindow, {
      defaultPath: path.join(dir, defaultName),
      filters: [{ name: '文档', extensions: [ext.replace('.', '')] }]
    });

    if (saveResult.canceled) return { success: false, canceled: true };

    fs.writeFileSync(saveResult.filePath, result.buffer);
    return { success: true, savedPath: saveResult.filePath, stats: result.stats };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('file:openInFinder', async (event, filePath) => {
  shell.showItemInFolder(filePath);
});

ipcMain.handle('app:getPresets', () => {
  return require('./core/presets').presets;
});
