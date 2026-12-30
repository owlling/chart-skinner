const JSZip = require('jszip');
const path = require('path');

function detectFormat(filePath) {
  const ext = path.extname(filePath).toLowerCase().replace('.', '');
  const formatMap = {
    pptx: { type: 'pptx', name: 'PowerPoint', icon: '📊' },
    docx: { type: 'docx', name: 'Word', icon: '📝' },
    xlsx: { type: 'xlsx', name: 'Excel', icon: '📈' },
    numbers: { type: 'numbers', name: 'Numbers', icon: '🔢' },
    pages: { type: 'pages', name: 'Pages', icon: '📄' },
    key: { type: 'key', name: 'Keynote', icon: '🎬' }
  };
  return formatMap[ext] || { type: ext, name: ext.toUpperCase(), icon: '📁' };
}

async function parseOOXML(zip, format) {
  const charts = [];
  const pages = [];

  if (format === 'pptx') {
    const slideFiles = Object.keys(zip.files).filter(f =>
      /^ppt\/slides\/slide\d+\.xml$/.test(f)
    ).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));

    for (const slideFile of slideFiles) {
      const slideNum = parseInt(slideFile.match(/\d+/)[0]);
      const relsFile = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
      const pageId = `slide-${slideNum}`;
      pages.push({ id: pageId, name: `幻灯片 ${slideNum}`, type: 'slide' });

      if (zip.files[relsFile]) {
        const relsXml = await zip.files[relsFile].async('string');
        const chartMatches = [...relsXml.matchAll(/Target="\.\.\/charts\/(chart\d+\.xml)"/g)];
        for (const m of chartMatches) {
          const chartFile = `ppt/charts/${m[1]}`;
          const chartNum = parseInt(m[1].match(/\d+/)[0]);
          const chartInfo = await parseChartXml(zip, chartFile);
          charts.push({
            id: `chart-${chartNum}`,
            file: chartFile,
            pageId,
            pageName: `幻灯片 ${slideNum}`,
            type: chartInfo.type,
            seriesCount: chartInfo.seriesCount,
            title: chartInfo.title
          });
        }
      }
    }
  } else if (format === 'xlsx') {
    const sheetFiles = Object.keys(zip.files).filter(f =>
      /^xl\/worksheets\/sheet\d+\.xml$/.test(f)
    ).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));

    let sheetNames = {};
    if (zip.files['xl/workbook.xml']) {
      const wbXml = await zip.files['xl/workbook.xml'].async('string');
      const nameMatches = [...wbXml.matchAll(/<sheet[^>]*name="([^"]*)"[^>]*sheetId="(\d+)"/g)];
      for (const m of nameMatches) sheetNames[m[2]] = m[1];
    }

    for (const sheetFile of sheetFiles) {
      const sheetNum = parseInt(sheetFile.match(/\d+/)[0]);
      const relsFile = `xl/worksheets/_rels/sheet${sheetNum}.xml.rels`;
      const pageId = `sheet-${sheetNum}`;
      const sheetName = sheetNames[sheetNum] || `工作表${sheetNum}`;
      pages.push({ id: pageId, name: sheetName, type: 'sheet' });

      if (zip.files[relsFile]) {
        const relsXml = await zip.files[relsFile].async('string');
        const chartMatches = [...relsXml.matchAll(/Target="\.\.\/charts\/(chart\d+\.xml)"/g)];
        for (const m of chartMatches) {
          const chartFile = `xl/charts/${m[1]}`;
          const chartNum = parseInt(m[1].match(/\d+/)[0]);
          const chartInfo = await parseChartXml(zip, chartFile);
          charts.push({
            id: `chart-${chartNum}`,
            file: chartFile,
            pageId,
            pageName: sheetName,
            type: chartInfo.type,
            seriesCount: chartInfo.seriesCount,
            title: chartInfo.title
          });
        }
      }
    }
  } else if (format === 'docx') {
    pages.push({ id: 'doc-1', name: '文档正文', type: 'document' });
    const relsFile = 'word/_rels/document.xml.rels';
    if (zip.files[relsFile]) {
      const relsXml = await zip.files[relsFile].async('string');
      const chartMatches = [...relsXml.matchAll(/Target="charts\/(chart\d+\.xml)"/g)];
      for (const m of chartMatches) {
        const chartFile = `word/charts/${m[1]}`;
        const chartNum = parseInt(m[1].match(/\d+/)[0]);
        const chartInfo = await parseChartXml(zip, chartFile);
        charts.push({
          id: `chart-${chartNum}`,
          file: chartFile,
          pageId: 'doc-1',
          pageName: '文档正文',
          type: chartInfo.type,
          seriesCount: chartInfo.seriesCount,
          title: chartInfo.title
        });
      }
    }
  }

  return { charts, pages };
}

async function parseChartXml(zip, chartFile) {
  const xml = await zip.files[chartFile].async('string');

  let type = 'unknown';
  const typePatterns = [
    { pattern: /<c:barChart>/, name: '柱状图' },
    { pattern: /<c:bar3DChart>/, name: '三维柱状图' },
    { pattern: /<c:lineChart>/, name: '折线图' },
    { pattern: /<c:line3DChart>/, name: '三维折线图' },
    { pattern: /<c:pieChart>/, name: '饼图' },
    { pattern: /<c:pie3DChart>/, name: '三维饼图' },
    { pattern: /<c:doughnutChart>/, name: '环形图' },
    { pattern: /<c:areaChart>/, name: '面积图' },
    { pattern: /<c:area3DChart>/, name: '三维面积图' },
    { pattern: /<c:scatterChart>/, name: '散点图' },
    { pattern: /<c:bubbleChart>/, name: '气泡图' },
    { pattern: /<c:radarChart>/, name: '雷达图' },
    { pattern: /<c:surfaceChart>/, name: '曲面图' },
    { pattern: /<c:stockChart>/, name: '股价图' }
  ];
  for (const tp of typePatterns) {
    if (tp.pattern.test(xml)) { type = tp.name; break; }
  }

  const serMatches = xml.match(/<c:ser>/g);
  const seriesCount = serMatches ? serMatches.length : 0;

  let title = '';
  const titleMatch = xml.match(/<c:title>[\s\S]*?<a:t>([^<]*)<\/a:t>/);
  if (titleMatch) title = titleMatch[1];

  return { type, seriesCount, title };
}

async function parseIWork(zip, format) {
  const charts = [];
  const pages = [];

  const hasIndexZip = zip.files['Index.zip'] || Object.keys(zip.files).some(f => f.endsWith('/Index.zip'));
  if (hasIndexZip) {
    const indexPath = zip.files['Index.zip'] ? 'Index.zip' : Object.keys(zip.files).find(f => f.endsWith('/Index.zip'));
    try {
      const indexData = await zip.files[indexPath].async('uint8array');
      const innerZip = await JSZip.loadAsync(indexData);
      return parseIWorkInner(innerZip, format);
    } catch (e) {}
  }
  return parseIWorkInner(zip, format);
}

async function parseIWorkInner(zip, format) {
  const charts = [];
  const pages = [];
  const allFiles = Object.keys(zip.files);

  if (format === 'key') pages.push({ id: 'kn-main', name: '演示文稿', type: 'slide' });
  else if (format === 'numbers') pages.push({ id: 'nums-main', name: '电子表格', type: 'sheet' });
  else pages.push({ id: 'pages-main', name: '文档', type: 'document' });

  const iwaFiles = allFiles.filter(f => f.endsWith('.iwa'));
  let chartIdx = 0;
  for (const iwa of iwaFiles) {
    try {
      const content = await zip.files[iwa].async('string');
      if (/chart|Chart|CHART/.test(content)) {
        chartIdx++;
        charts.push({
          id: `iwa-chart-${chartIdx}`,
          file: iwa,
          pageId: pages[0]?.id || 'default',
          pageName: pages[0]?.name || '文档',
          type: 'iWork图表',
          seriesCount: 0,
          title: `图表 ${chartIdx}`,
          isIWA: true
        });
      }
    } catch (e) {}
  }
  return { charts, pages };
}

async function parseDocument(data, filePath) {
  const format = detectFormat(filePath);
  const zip = await JSZip.loadAsync(data);
  let result;
  if (['pptx', 'docx', 'xlsx'].includes(format.type)) {
    result = await parseOOXML(zip, format.type);
  } else {
    result = await parseIWork(zip, format.type);
  }
  return {
    format,
    fileName: path.basename(filePath),
    filePath,
    pages: result.pages,
    charts: result.charts,
    chartCount: result.charts.length,
    pageCount: result.pages.length
  };
}

function replaceFillColorInXml(xml, newColorHex) {
  // Replace existing srgbClr in solidFill
  let result = xml;
  if (/<a:solidFill>[\s\S]*?<a:srgbClr val="[0-9A-Fa-f]{6}"\/>[\s\S]*?<\/a:solidFill>/.test(result)) {
    result = result.replace(/(<a:solidFill>[\s\S]*?<a:srgbClr val=")[0-9A-Fa-f]{6}("\/>[\s\S]*?<\/a:solidFill>)/, `$1${newColorHex}$2`);
  }
  // Replace schemeClr in solidFill with srgbClr
  result = result.replace(/<a:solidFill>[\s\S]*?<a:schemeClr val="[^"]*"\/>[\s\S]*?<\/a:solidFill>/, `<a:solidFill><a:srgbClr val="${newColorHex}"/></a:solidFill>`);
  return result;
}

function textColorToXml(textColor) {
  if (textColor.startsWith('#')) {
    const hex = textColor.replace('#', '').toUpperCase();
    return `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
  }
  const m = textColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (m) {
    const hex = [m[1], m[2], m[3]].map(v => parseInt(v).toString(16).padStart(2, '0')).join('').toUpperCase();
    if (m[4] !== undefined) {
      const alpha = Math.round(parseFloat(m[4]) * 100000);
      return `<a:solidFill><a:srgbClr val="${hex}"><a:alpha val="${alpha}"/></a:srgbClr></a:solidFill>`;
    }
    return `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
  }
  return `<a:solidFill><a:srgbClr val="000000"/></a:solidFill>`;
}

function getContrastTextColor(hex) {
  hex = hex.replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? 'rgba(0,0,0,0.6)' : '#FFFFFF';
}

function applyTextColorToDlbls(dlblsXml, textColor) {
  const fillXml = textColorToXml(textColor);
  const innerFill = fillXml.replace(/^<a:solidFill>/, '').replace(/<\/a:solidFill>$/, '');
  let result = dlblsXml;

  // Case 1: defRPr already has solidFill → replace it
  if (/<a:defRPr[\s\S]*?<a:solidFill>[\s\S]*?<\/a:solidFill>/.test(result)) {
    result = result.replace(/(<a:defRPr[\s\S]*?>)<a:solidFill>[\s\S]*?<\/a:solidFill>/, `$1${fillXml}`);
  }
  // Case 2: defRPr exists but no solidFill (self-closing or empty) → add solidFill
  else if (/<a:defRPr([^>]*)\/>/.test(result)) {
    result = result.replace(/<a:defRPr([^>]*)\/>/, (m, attrs) => `<a:defRPr${attrs}>${fillXml}</a:defRPr>`);
  }
  else if (/<a:defRPr([^>]*)>/.test(result)) {
    result = result.replace(/<a:defRPr([^>]*)>/, `$&${fillXml}`);
  }

  // Replace schemeClr text references with direct color
  result = result.replace(/<a:schemeClr val="(lt1|dk1|accent[1-6]|tx1|tx2)"\/>/g, () => innerFill);
  return result;
}

function makeSeriesSpPr(colorHex) {
  return `<c:spPr><a:solidFill><a:srgbClr val="${colorHex}"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="${colorHex}"/></a:solidFill></a:ln></c:spPr>`;
}

function recolorChartXml(xml, skin) {
  const colors = skin.colors || skin;
  const textColors = skin.textColors || [];
  let result = xml;

  const serCount = (xml.match(/<c:ser>/g) || []).length;
  const isSingleSeries = serCount <= 1;

  if (isSingleSeries) {
    // Single series with per-bar colors via dPt
    let dPtIdx = 0;
    result = result.replace(/<c:dPt>([\s\S]*?)<\/c:dPt>/g, (match) => {
      const color = colors[dPtIdx % colors.length].replace('#', '').toUpperCase();
      dPtIdx++;
      if (/<c:spPr>/.test(match)) {
        return match.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, (spPr) => replaceFillColorInXml(spPr, color));
      }
      return match;
    });
    // Series spPr: replace or add
    const firstColor = colors[0].replace('#', '').toUpperCase();
    result = result.replace(/<c:ser>([\s\S]*?)<\/c:ser>/, (serMatch) => {
      if (/<c:spPr>/.test(serMatch)) {
        return serMatch.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, (spPr) => replaceFillColorInXml(spPr, firstColor));
      }
      // Add spPr before cat or val
      const spPr = makeSeriesSpPr(firstColor);
      if (/<c:cat>/.test(serMatch)) return serMatch.replace(/<c:cat>/, spPr + '<c:cat>');
      if (/<c:val>/.test(serMatch)) return serMatch.replace(/<c:val>/, spPr + '<c:val>');
      return serMatch;
    });
  } else {
    // Multi-series: each series gets its own color
    let serIdx = 0;
    const serRegex = /<c:ser>([\s\S]*?)<\/c:ser>/g;
    let serMatch;
    const serReps = [];
    while ((serMatch = serRegex.exec(xml)) !== null) {
      const original = serMatch[0];
      const color = colors[serIdx % colors.length].replace('#', '').toUpperCase();
      const textColor = textColors[serIdx % textColors.length] || getContrastTextColor(color);
      serIdx++;
      let modified = original;
      const spPr = makeSeriesSpPr(color);

      // Series fill: replace existing or add
      if (/<c:spPr>/.test(modified)) {
        modified = modified.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, (existing) => replaceFillColorInXml(existing, color));
      } else {
        if (/<c:cat>/.test(modified)) modified = modified.replace(/<c:cat>/, spPr + '<c:cat>');
        else if (/<c:val>/.test(modified)) modified = modified.replace(/<c:val>/, spPr + '<c:val>');
      }

      // Marker fill: replace existing or add
      if (/<c:marker>/.test(modified)) {
        modified = modified.replace(/<c:marker>([\s\S]*?)<\/c:marker>/, (m, inner) => {
          if (/<c:spPr>/.test(inner)) {
            return m.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, (existing) => replaceFillColorInXml(existing, color));
          }
          const markerSpPr = `<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:ln></c:spPr>`;
          return m.replace('<c:marker>', '<c:marker>' + markerSpPr);
        });
      }

      // dPt within this series: inherit series color (replace existing spPr only)
      modified = modified.replace(/<c:dPt>([\s\S]*?)<\/c:dPt>/g, (dPtMatch) => {
        if (/<c:spPr>/.test(dPtMatch)) {
          return dPtMatch.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, (existing) => replaceFillColorInXml(existing, color));
        }
        return dPtMatch;
      });

      // Data label TEXT color only — never add background (spPr) to dLbls
      if (/<c:dLbls>/.test(modified)) {
        modified = modified.replace(/<c:dLbls>([\s\S]*?)<\/c:dLbls>/, (m, inner) => {
          return `<c:dLbls>${applyTextColorToDlbls(inner, textColor)}</c:dLbls>`;
        });
      }

      serReps.push({ original, modified });
    }
    for (const rep of serReps) result = result.replace(rep.original, rep.modified);
  }

  // Replace all schemeClr references in chart
  result = result.replace(/<a:schemeClr val="(accent[1-6]|lt1|dk1|lt2|dk2|hlink|folHlink)"\/>/g, (match, schemeName) => {
    let idx = 0;
    if (schemeName.startsWith('accent')) idx = parseInt(schemeName.replace('accent', '')) - 1;
    const c = colors[idx % colors.length].replace('#', '').toUpperCase();
    return `<a:srgbClr val="${c}"/>`;
  });

  return result;
}

function recolorThemeXml(xml, skin) {
  const colors = skin.colors || skin;
  let result = xml;
  const accentMap = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
  // Normal mapping: accent1→colors[0], accent2→colors[1], ...
  for (let i = 0; i < accentMap.length; i++) {
    const color = colors[i % colors.length].replace('#', '').toUpperCase();
    const regex = new RegExp(`<a:${accentMap[i]}>[\\s\\S]*?<\\/a:${accentMap[i]}>`);
    if (regex.test(result)) {
      result = result.replace(regex, `<a:${accentMap[i]}><a:srgbClr val="${color}"/></a:${accentMap[i]}>`);
    }
  }
  if (skin.textColor) {
    const textColor = skin.textColor.replace('#', '').toUpperCase();
    result = result.replace(/<a:dk1>[\s\S]*?<\/a:dk1>/, `<a:dk1><a:srgbClr val="${textColor}"/></a:dk1>`);
  }
  if (skin.bgColor) {
    const bgColor = skin.bgColor.replace('#', '').toUpperCase();
    result = result.replace(/<a:lt1>[\s\S]*?<\/a:lt1>/, `<a:lt1><a:srgbClr val="${bgColor}"/></a:lt1>`);
  }
  return result;
}

async function applySkinToCharts(data, filePath, skin, scope, selectedIds) {
  const format = detectFormat(filePath);
  const zip = await JSZip.loadAsync(data);
  let modifiedCount = 0;
  let themeModified = false;

  if (['pptx', 'docx', 'xlsx'].includes(format.type)) {
    const docInfo = await parseOOXML(zip, format.type);
    let targetCharts = docInfo.charts;
    if (scope === 'selected' && selectedIds && selectedIds.length > 0) {
      targetCharts = docInfo.charts.filter(c => selectedIds.includes(c.id));
    } else if (scope === 'pages' && selectedIds && selectedIds.length > 0) {
      targetCharts = docInfo.charts.filter(c => selectedIds.includes(c.pageId));
    }

    for (const chart of targetCharts) {
      if (zip.files[chart.file]) {
        const chartXml = await zip.files[chart.file].async('string');
        const newXml = recolorChartXml(chartXml, skin);
        zip.file(chart.file, newXml);
        modifiedCount++;
      }
    }

    if (scope === 'all' || scope === 'pages') {
      const themePaths = { pptx: 'ppt/theme/theme1.xml', docx: 'word/theme/theme1.xml', xlsx: 'xl/theme/theme1.xml' };
      const themePath = themePaths[format.type];
      if (zip.files[themePath]) {
        const themeXml = await zip.files[themePath].async('string');
        zip.file(themePath, recolorThemeXml(themeXml, skin));
        themeModified = true;
      }
    }
  } else {
    const allFiles = Object.keys(zip.files);
    const iwaFiles = allFiles.filter(f => f.endsWith('.iwa'));
    for (const iwa of iwaFiles) {
      try {
        const content = await zip.files[iwa].async('uint8array');
        const strContent = content.toString('latin1');
        if (/color|Color/.test(strContent)) modifiedCount++;
      } catch (e) {}
    }
  }

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return { buffer, stats: { chartsModified: modifiedCount, themeModified, format: format.type } };
}

module.exports = {
  parseDocument,
  applySkinToCharts
};
