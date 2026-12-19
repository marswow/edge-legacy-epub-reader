/**
 * Generates a rich, valid EPUB 3 sample book (bilingual Chinese & English)
 * with cover art, nested TOC, multiple multi-page chapters, illustration,
 * table, and EPUB 3 footnote so all Legacy Edge BookViewer features can be
 * tested immediately.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const AdmZip = require('adm-zip');
const { importCliEpub } = require('../server/index');

const OUT_PATH = path.join(__dirname, '..', 'data', 'EdgeLegacy-Sample.epub');

/**
 * Generates a valid, visually crisp 420x240 RGB PNG buffer purely in Node (no native deps)
 * so BookViewer's ImagePreprocessor (>= 300px threshold) enables authentic Image Zoom Popup.
 */
function createSamplePngBuffer(width = 420, height = 240) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[n] = c >>> 0;
  }
  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }
  function makeChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 3;
      // Soft gradient canvas with 3 Edge-blue / amber / green architectural cards
      let r = 242 - Math.round((y / height) * 18);
      let g = 247 - Math.round((y / height) * 14);
      let b = 252 - Math.round((y / height) * 8);

      const inBorder = x < 4 || x >= width - 4 || y < 4 || y >= height - 4;
      const inBox1 = x >= 24 && x < 136 && y >= 50 && y < 190;
      const inBox2 = x >= 154 && x < 266 && y >= 50 && y < 190;
      const inBox3 = x >= 284 && x < 396 && y >= 50 && y < 190;
      const inArrow1 = x >= 136 && x < 154 && y >= 116 && y < 124;
      const inArrow2 = x >= 266 && x < 284 && y >= 116 && y < 124;

      if (inBorder) { r = 0; g = 120; b = 215; }
      else if (inBox1) {
        const edge = x < 28 || x >= 132 || y < 54 || y >= 186;
        r = edge ? 0 : 226; g = edge ? 120 : 240; b = edge ? 215 : 252;
        if (y >= 54 && y < 78 && !edge) { r = 0; g = 120; b = 215; }
      } else if (inBox2) {
        const edge = x < 158 || x >= 262 || y < 54 || y >= 186;
        r = edge ? 200 : 255; g = edge ? 138 : 246; b = edge ? 0 : 220;
        if (y >= 54 && y < 78 && !edge) { r = 200; g = 138; b = 0; }
      } else if (inBox3) {
        const edge = x < 288 || x >= 392 || y < 54 || y >= 186;
        r = edge ? 16 : 230; g = edge ? 124 : 247; b = edge ? 16 : 232;
        if (y >= 54 && y < 78 && !edge) { r = 16; g = 124; b = 16; }
      } else if (inArrow1 || inArrow2) {
        r = 0; g = 90; b = 158;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', zlib.deflateSync(raw)),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

const COVER_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900" width="600" height="900">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f4c81"/>
      <stop offset="55%" stop-color="#0078d7"/>
      <stop offset="100%" stop-color="#004e8c"/>
    </linearGradient>
  </defs>
  <rect width="600" height="900" fill="url(#bg)"/>
  <rect x="44" y="44" width="512" height="812" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2"/>
  <circle cx="300" cy="270" r="92" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.45)" stroke-width="3"/>
  <path d="M240 230 h52 a18 18 0 0 1 18 18 v76 a12 12 0 0 0 -12 -12 h-58 z M360 230 h-52 a18 18 0 0 0 -18 18 v76 a12 12 0 0 1 12 -12 h58 z" fill="#ffffff"/>
  <text x="300" y="460" text-anchor="middle" fill="#ffffff" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="40" font-weight="700">Edge 经典阅读体验</text>
  <text x="300" y="514" text-anchor="middle" fill="rgba(255,255,255,0.88)" font-family="Segoe UI, sans-serif" font-size="22">Legacy EdgeHTML BookViewer</text>
  <line x1="180" y1="560" x2="420" y2="560" stroke="rgba(255,255,255,0.45)" stroke-width="2"/>
  <text x="300" y="616" text-anchor="middle" fill="rgba(255,255,255,0.8)" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="20">EPUB 3 示例测试电子书</text>
  <text x="300" y="800" text-anchor="middle" fill="rgba(255,255,255,0.65)" font-family="Segoe UI, sans-serif" font-size="16">Extracted Standalone Edition</text>
</svg>`;

const STYLE_CSS = `
body {
  font-family: "Georgia", "Songti SC", "SimSun", serif;
  line-height: 1.75;
  color: #1f1f1f;
}
h1 {
  font-size: 1.7em;
  margin-top: 0.4em;
  margin-bottom: 0.8em;
  border-bottom: 1px solid #d0d0d0;
  padding-bottom: 0.3em;
}
h2 {
  font-size: 1.25em;
  margin-top: 1.2em;
  margin-bottom: 0.5em;
  color: #005a9e;
}
p {
  text-indent: 2em;
  margin: 0.7em 0;
}
blockquote {
  margin: 1em 1.2em;
  padding: 0.6em 1em;
  border-left: 3px solid #0078d7;
  background: rgba(0, 120, 215, 0.06);
  font-style: italic;
}
table {
  width: 100%;
  border-collapse: collapse;
  margin: 1em 0;
  font-size: 0.92em;
}
th, td {
  border: 1px solid #bbb;
  padding: 6px 10px;
  text-align: left;
}
th {
  background: rgba(0, 0, 0, 0.05);
}
figure {
  text-align: center;
  margin: 1.2em 0;
}
figcaption {
  font-size: 0.88em;
  color: #666;
  margin-top: 0.4em;
}
`;

const CHAPTERS = [
  {
    id: 'ch1',
    href: 'Text/chapter1.xhtml',
    title: '第一章：重逢 EdgeHTML 经典阅读器',
    subId: 'sec1-2',
    subTitle: '1.2 为什么大家如此怀念旧版 Edge 的 EPUB 阅读器',
    body: `
      <span id="pg1" epub:type="pagebreak" title="1"></span>
      <h1>第一章：重逢 EdgeHTML 经典阅读器</h1>
      <p>在 Windows 10 创意者更新（Creators Update）至 1909 版本期间，采用 EdgeHTML 内核的旧版 Microsoft Edge 曾内置了一款极为出色的原生 EPUB 电子书阅读器。无需安装笨重的第三方桌面软件，只需双击任意本地 <code>.epub</code> 文件，即可在数毫秒内以清爽的双页或单页排版展开阅读。</p>
      <p>与许多基于简单网页滚动条的浏览器插件不同，微软为旧版 Edge 专门设计了一套名为 <strong>BookViewer</strong> 的 TypeScript/JavaScript 阅读引擎，配合原生 C++ 的 <code>EdgeContent.dll</code> 解析器，实现了精准的 CFI（Canonical Fragment Identifier）位置追踪、流畅的分页排版、多色荧光笔高亮、页边批注笔记、全文检索，以及集成自然语音高亮跟随的“大声朗读”功能<a id="fnref1" epub:type="noteref" href="#fn1">[1]</a>。你也可以直接点击跨章锚点链接：<a id="xref-ch3" href="chapter3.xhtml#sec3-2">跳转到第三章 3.2 节</a>，随后用 Alt + 左方向键返回此处。</p>
      <blockquote>“好的阅读器应当在阅读开始的那一刻悄然隐去，只留下恰到好处的留白、舒适的字距与翻页时如纸书般的笃定感。”</blockquote>
      <p>遗憾的是，当 Microsoft Edge 转向 Chromium 内核后，这套精雕细琢的原生 EPUB 阅读器随之退场。今天，通过从原版 Windows 10 系统包 <code>Microsoft.MicrosoftEdge_8wekyb3d8bbwe</code> 中完整提取出 <code>bookviewer.js</code>、<code>bookviewer.css</code>、<code>bookcontent.css</code> 及 MDL2 图标字体，并编写现代浏览器兼容适配层与本地宿主服务，我们让这款经典阅读器以独立项目的形式重获新生。</p>

      <span id="pg2" epub:type="pagebreak" title="2"></span>
      <h2 id="sec1-2">1.2 为什么大家如此怀念旧版 Edge 的 EPUB 阅读器</h2>
      <p>回顾当年的使用体验，用户最称道的几个核心细节全部被完整保留了下来：第一是<strong>默认即美观的排版与留白</strong>，宽屏自动切换双页摊开、窄窗自动回归单页，并支持一键手动锁定单页或双页布局；第二是<strong>护眼四色主题</strong>（默认白、护眼米黄 Sepia、柔和灰 Gray、夜间深黑 Dark），其中深色模式更是巧妙地保持插图原色不反白。</p>
      <p>第三是<strong>无打扰的沉浸式界面</strong>：顶部工具栏与底部进度条在阅读时自动收起，鼠标移至屏幕顶部或底部，或者轻点页面空白处时才优雅滑出。你可以试着拖动底部的进度滑块，体验实时章节提示；也可以用键盘方向键、空格键、鼠标滚轮或页面两侧的翻页箭头翻阅本书。</p>
      <p>第四是<strong>完整的学习与批注体系</strong>：用鼠标拖动选中本段中的任意一句话，页面上方就会立刻弹出经典的高亮与笔记菜单，支持黄、绿、蓝、粉四色荧光高亮、下划线标记、文字批注以及一键复制，所有数据都会自动持久化保存在本地目录中，下次重新打开依然精准定位。</p>
      <aside epub:type="footnote" id="fn1">
        <p>[1] 本项目中的 <code>bookviewer.js</code>（570 KB）、<code>bookviewer.css</code>（104 KB）与 <code>bookcontent.css</code>（89 KB）均直接提取自 Windows 10 1909 原始 EdgeHTML 程序包，仅在外部通过独立适配层替换 EdgeHTML 专有的 CSS Regions API。</p>
      </aside>
    `,
  },
  {
    id: 'ch2',
    href: 'Text/chapter2.xhtml',
    title: '第二章：原版引擎架构与提取揭秘',
    subId: 'sec2-2',
    subTitle: '2.2 从 CSS Regions 到现代多栏分页的无缝桥接',
    body: `
      <span id="pg3" epub:type="pagebreak" title="3"></span>
      <h1>第二章：原版引擎架构与提取揭秘</h1>
      <p>打开原版系统中的 <code>EdgeContent.dll</code> 与 <code>Assets/BookViewer/</code> 目录，可以看到旧版 Edge EPUB 阅读器采用了极其清晰的前后端分层架构。这种清晰的解耦，正是我们能够将其原汁原味独立提取出来的关键所在。</p>
      <table>
        <thead>
          <tr><th>层级</th><th>原版 EdgeHTML 实现</th><th>本独立项目实现</th></tr>
        </thead>
        <tbody>
          <tr><td>EPUB 解包与解析</td><td><code>EdgeContent.dll</code> (C++ OCF/OPF/NAV/NCX)</td><td><code>server/epub-parser.js</code> (Node.js)</td></tr>
          <tr><td>核心排版与交互引擎</td><td><code>Assets/BookViewer/js/bookviewer.js</code></td><td><strong>原版 570KB 文件原样保留</strong></td></tr>
          <tr><td>内容排版与主题样式</td><td><code>bookviewer.css</code> &amp; <code>bookcontent.css</code></td><td><strong>原版样式原样保留</strong> + 极简兼容补丁</td></tr>
          <tr><td>分页布局原语</td><td>EdgeHTML 专有 CSS Regions (<code>msFlowInto</code>)</td><td><code>edgehtml-compat.js</code> (标准 CSS Multi-Column)</td></tr>
          <tr><td>外壳工具栏与数据存储</td><td>Windows UWP XAML + ESE <code>spartan.edb</code></td><td>仿原版 Fluent Web Chrome + 本地 JSON 存储</td></tr>
        </tbody>
      </table>

      <span id="pg4" epub:type="pagebreak" title="4"></span>
      <h2 id="sec2-2">2.2 从 CSS Regions 到现代多栏分页的无缝桥接</h2>
      <p>在剖析 570 KB 的 <code>bookviewer.js</code> 后，我们发现整个引擎包含 249 个精心设计的类（涵盖 CFI 解析、全书搜索、高亮批注、目录树、大声朗读、图片缩放弹窗等），而其中真正依赖 EdgeHTML 专有 API 的地方极其集中：主要是 <code>ReflowableDocumentPageProvider</code> 与 <code>ReflowablePage</code> 中使用的 <code>msFlowInto</code>、<code>msFlowFrom</code>、<code>msGetRegionContent</code> 和 <code>msRegionOverflow</code>。</p>
      <p>通过 <code>edgehtml-compat.js</code>，我们在不修改原版引擎文件一字节的前提下，将分页后端无缝桥接到现代浏览器原生支持的 CSS Multi-Column 引擎，并利用二分查找与 <code>Range.getClientRects()</code> 高速重建每一页对应的 DOM 范围，让原版引擎内置的书签、CFI 进度保存、字体缩放重排恢复位置、搜索跳转与高亮渲染全部如原生般流畅运作。</p>
      <figure>
        <img id="sample-png" src="../Images/diagram.png" alt="EdgeHTML BookViewer Three-Layer Diagram" width="420" height="240" />
        <figcaption>图 2-1：点击此高分辨率 PNG 插图即可弹出原版图片缩放查看器</figcaption>
      </figure>
      <figure>
        <svg id="sample-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 180" width="480" height="166">
          <rect x="8" y="20" width="140" height="130" rx="8" fill="#e8f3fc" stroke="#0078d7" stroke-width="2"/>
          <text x="78" y="76" text-anchor="middle" font-size="14" font-weight="700" fill="#004e8c">Node EPUB</text>
          <text x="78" y="98" text-anchor="middle" font-size="12" fill="#333">OPF / NAV / Content</text>
          <path d="M154 85 L186 85" stroke="#0078d7" stroke-width="2.5" marker-end="url(#arr)"/>
          <rect x="190" y="20" width="150" height="130" rx="8" fill="#fff6e0" stroke="#c88a00" stroke-width="2"/>
          <text x="265" y="72" text-anchor="middle" font-size="14" font-weight="700" fill="#7a5200">BookViewer.js</text>
          <text x="265" y="94" text-anchor="middle" font-size="11.5" fill="#444">Original 570KB Engine</text>
          <text x="265" y="114" text-anchor="middle" font-size="11" fill="#666">+ edgehtml-compat.js</text>
          <path d="M346 85 L378 85" stroke="#0078d7" stroke-width="2.5"/>
          <rect x="382" y="20" width="130" height="130" rx="8" fill="#eaf7ea" stroke="#107c10" stroke-width="2"/>
          <text x="447" y="76" text-anchor="middle" font-size="14" font-weight="700" fill="#0b5a0b">XAML Chrome</text>
          <text x="447" y="98" text-anchor="middle" font-size="12" fill="#333">TOC / Notes / TTS</text>
        </svg>
        <figcaption>图 2-2：独立版 Edge Legacy EPUB 阅读器三层矢量架构图（支持 SVG 弹窗缩放）</figcaption>
      </figure>
      <p>现在，你可以点击右上角的“文本选项（Aa）”按钮，尝试切换字号、宽松文本间距、字体风格（图书默认、经典衬线、现代简洁等），或是切换“护眼米黄 / 夜间深黑”主题，观察原版 <code>bookcontent.css</code> 的细腻渲染效果。</p>
    `,
  },
  {
    id: 'ch3',
    href: 'Text/chapter3.xhtml',
    title: 'Chapter 3: The Art of Digital Reading',
    subId: 'sec3-2',
    subTitle: '3.2 Testing Search, Highlights, and Read Aloud',
    body: `
      <span id="pg5" epub:type="pagebreak" title="5"></span>
      <h1>Chapter 3: The Art of Digital Reading</h1>
      <p>When Microsoft introduced native EPUB support in Legacy Edge, digital publishing engineers praised its clean typographic defaults. Rather than forcing every reader through complex preference dialogs, the viewer paired generous margins with balanced line heights and instant two-page spreads on desktop monitors.</p>
      <p>Even years later, the architecture of <strong>BookViewer</strong> stands out for its attention to accessibility and polish. Canonical Fragment Identifiers ensure that changing font sizes from Small to Extra Large keeps your exact paragraph anchored at the top of the screen—never losing your place mid-sentence.</p>
      <p>Try testing the full-text search feature right now: press <strong>Ctrl + F</strong> (or click the magnifying glass icon in the top bar) and search for words like <code>BookViewer</code>, <code>typography</code>, or <code>阅读器</code>. The engine scans every spine document asynchronously and displays surrounding context snippets so you can jump straight to any match.</p>

      <span id="pg6" epub:type="pagebreak" title="6"></span>
      <h2 id="sec3-2">3.2 Testing Search, Highlights, and Read Aloud</h2>
      <p>Select any phrase in this paragraph with your mouse to open the classic Edge annotation bar. Choose Yellow, Green, Blue, or Pink to highlight the passage, add a red underline, or open the sticky note card to attach personal commentary. Every bookmark and note appears immediately in the right-hand hub panel and persists across restarts.</p>
      <p>Finally, click the <strong>Read Aloud</strong> button in the top reading bar. Using the browser's built-in Web Speech API connected directly to Legacy Edge's original <code>ReadOutLoudViewModel</code>, the reader dims surrounding content and highlights each spoken sentence and word in real time, automatically turning pages as it reads through the chapter.</p>
      <p>Welcome back to the classic Edge EPUB reading experience—now standalone, local-first, and ready for your entire personal library.</p>
    `,
  },
];

function wrapXhtml(title, bodyHtml) {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <link rel="stylesheet" type="text/css" href="../Styles/style.css" />
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

function buildSampleEpub(options = {}) {
  const outPath = options.outPath || OUT_PATH;
  const doImport = options.importToLibrary !== false;
  const zip = new AdmZip();

  // EPUB spec requires uncompressed mimetype as first entry (AdmZip addFile stores nicely)
  zip.addFile('mimetype', Buffer.from('application/epub+zip', 'utf8'));

  zip.addFile(
    'META-INF/container.xml',
    Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`, 'utf8')
  );

  zip.addFile('OEBPS/Images/cover.svg', Buffer.from(COVER_SVG, 'utf8'));
  zip.addFile('OEBPS/Images/diagram.png', createSamplePngBuffer(420, 240));
  zip.addFile('OEBPS/Styles/style.css', Buffer.from(STYLE_CSS, 'utf8'));

  // Nav XHTML (EPUB 3 TOC + Landmarks)
  const navItems = CHAPTERS.map(ch => `
      <li>
        <a href="${ch.href}">${ch.title}</a>
        <ol>
          <li><a href="${ch.href}#${ch.subId}">${ch.subTitle}</a></li>
        </ol>
      </li>`).join('');

  const navXhtml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head>
  <meta charset="utf-8" />
  <title>目录</title>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>目录</h1>
    <ol>${navItems}
    </ol>
  </nav>
  <nav epub:type="page-list" id="page-list" hidden="hidden">
    <h1>Page List</h1>
    <ol>
      <li><a href="Text/chapter1.xhtml#pg1">1</a></li>
      <li><a href="Text/chapter1.xhtml#pg2">2</a></li>
      <li><a href="Text/chapter2.xhtml#pg3">3</a></li>
      <li><a href="Text/chapter2.xhtml#pg4">4</a></li>
      <li><a href="Text/chapter3.xhtml#pg5">5</a></li>
      <li><a href="Text/chapter3.xhtml#pg6">6</a></li>
    </ol>
  </nav>
  <nav epub:type="landmarks" hidden="hidden">
    <ol>
      <li><a epub:type="bodymatter" href="Text/chapter1.xhtml">正文开始</a></li>
    </ol>
  </nav>
</body>
</html>`;

  zip.addFile('OEBPS/nav.xhtml', Buffer.from(navXhtml, 'utf8'));

  for (const ch of CHAPTERS) {
    zip.addFile(`OEBPS/${ch.href}`, Buffer.from(wrapXhtml(ch.title, ch.body), 'utf8'));
  }

  const manifestItems = CHAPTERS.map(
    ch => `    <item id="${ch.id}" href="${ch.href}" media-type="application/xhtml+xml"/>`
  ).join('\n');

  const spineItems = CHAPTERS.map(
    ch => `    <itemref idref="${ch.id}"/>`
  ).join('\n');

  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-CN">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:edge-legacy-sample-epub-2026</dc:identifier>
    <dc:title>Edge 经典阅读体验：BookViewer 示例书</dc:title>
    <dc:creator>Legacy Edge Archive Project</dc:creator>
    <dc:publisher>Standalone Edition</dc:publisher>
    <dc:language>zh-CN</dc:language>
    <meta property="dcterms:modified">2026-12-19T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="cover-image" href="Images/cover.svg" media-type="image/svg+xml" properties="cover-image"/>
    <item id="diagram-png" href="Images/diagram.png" media-type="image/png"/>
    <item id="css" href="Styles/style.css" media-type="text/css"/>
${manifestItems}
  </manifest>
  <spine>
${spineItems}
  </spine>
</package>`;

  zip.addFile('OEBPS/content.opf', Buffer.from(opf, 'utf8'));

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  zip.writeZip(outPath);
  if (!options.silent) console.log('[Sample] Created sample EPUB:', outPath);

  if (doImport) {
    const rec = importCliEpub(outPath);
    if (!options.silent) console.log('[Sample] Imported into library:', rec.id, '-', rec.title);
    return rec;
  }
  return outPath;
}

if (require.main === module) {
  buildSampleEpub();
}

module.exports = { buildSampleEpub, OUT_PATH };
