const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  const appPath = context.appOutDir;
  const appName = context.packager.appInfo.productFilename;
  const frameworkPath = path.join(
    appPath,
    `${appName}.app`,
    'Contents',
    'Frameworks',
    'Electron Framework.framework',
    'Versions',
    'A',
    'Resources'
  );

  if (!fs.existsSync(frameworkPath)) return;

  const keepLocales = ['en.lproj', 'zh_CN.lproj'];
  const items = fs.readdirSync(frameworkPath);
  let removed = 0;
  let savedBytes = 0;

  for (const item of items) {
    if (item.endsWith('.lproj') && !keepLocales.includes(item)) {
      const fullPath = path.join(frameworkPath, item);
      try {
        const size = dirSize(fullPath);
        fs.rmSync(fullPath, { recursive: true, force: true });
        removed++;
        savedBytes += size;
      } catch (e) {}
    }
  }

  console.log(`[afterPack] Removed ${removed} locales, saved ${(savedBytes / 1024 / 1024).toFixed(1)}MB`);
};

function dirSize(dir) {
  let total = 0;
  try {
    const items = fs.readdirSync(dir, { withFileTypes: true });
    for (const item of items) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) total += dirSize(full);
      else total += fs.statSync(full).size;
    }
  } catch (e) {}
  return total;
}
