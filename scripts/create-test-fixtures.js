/**
 * Generates Fixed-Layout (FXL) and Right-to-Left (RTL) EPUB 3 test fixtures
 * used by the 1:1 Legacy Edge Parity Test Suite (`npm test`).
 */
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const FIXTURES_DIR = path.join(__dirname, '..', 'tests', 'fixtures');

function buildFixedLayoutFixture() {
  const outPath = path.join(FIXTURES_DIR, 'fixed-layout-sample.epub');
  const zip = new AdmZip();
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

  const coverSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 750" width="600" height="750">
  <rect width="600" height="750" fill="#1b3a57"/>
  <rect x="36" y="36" width="528" height="678" fill="none" stroke="#f0b429" stroke-width="4"/>
  <text x="300" y="310" text-anchor="middle" fill="#ffffff" font-family="Segoe UI, sans-serif" font-size="42" font-weight="700">FIXED LAYOUT</text>
  <text x="300" y="368" text-anchor="middle" fill="#f0b429" font-family="Segoe UI, sans-serif" font-size="24">EPUB 3 Pre-Paginated Atlas</text>
  <text x="300" y="640" text-anchor="middle" fill="rgba(255,255,255,0.75)" font-family="Segoe UI, sans-serif" font-size="18">800 × 1000 Viewport Spread</text>
</svg>`;
  zip.addFile('OEBPS/Images/cover.svg', Buffer.from(coverSvg, 'utf8'));

  const pages = [
    {
      id: 'p1',
      href: 'Pages/page1.xhtml',
      title: 'Page 1: Cover Plate',
      bg: '#162d47',
      fg: '#ffffff',
      accent: '#f0b429',
      subtitle: 'Legacy Edge Fixed-Layout Parity Fixture',
      desc: 'This pre-paginated EPUB 3 tests 2-page spread layout, 1-page toggle, Zoom In / Zoom Out, Fit-to-Page / Fit-to-Width, and Go-to-Page.',
    },
    {
      id: 'p2',
      href: 'Pages/page2.xhtml',
      title: 'Page 2: Architecture Blueprint',
      bg: '#f7f3ea',
      fg: '#1f2933',
      accent: '#0078d7',
      subtitle: 'FixedContentViewer & ZoomProcessor',
      desc: 'Each page declares a fixed 800×1000 CSS viewport and renders pixel-accurately inside FixedSpreadView.',
    },
    {
      id: 'p3',
      href: 'Pages/page3.xhtml',
      title: 'Page 3: Spread Geometry',
      bg: '#eef5f9',
      fg: '#102a43',
      accent: '#107c10',
      subtitle: 'Left & Right Paired Spreads',
      desc: 'Wide desktop viewports present facing pages side-by-side; clicking the page-layout toggle switches cleanly between 2-page and 1-page modes.',
    },
    {
      id: 'p4',
      href: 'Pages/page4.xhtml',
      title: 'Page 4: Colophon & Verification',
      bg: '#23272f',
      fg: '#f3f4f6',
      accent: '#38bdf8',
      subtitle: 'End of Fixed-Layout Sample',
      desc: 'Use the bottom Go-to-Page box or seek slider to jump directly to any numbered plate from 1 to 4.',
    },
  ];

  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const xhtml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en">
<head>
  <meta charset="utf-8" />
  <title>${p.title}</title>
  <meta name="viewport" content="width=800, height=1000" />
  <style>
    html, body { margin: 0; padding: 0; width: 800px; height: 1000px; overflow: hidden; background: ${p.bg}; color: ${p.fg}; font-family: "Segoe UI", sans-serif; }
    .plate { box-sizing: border-box; width: 800px; height: 1000px; padding: 64px; display: flex; flex-direction: column; justify-content: space-between; border: 12px solid ${p.accent}; }
    .badge { display: inline-block; padding: 8px 18px; background: ${p.accent}; color: #fff; font-weight: 700; font-size: 20px; border-radius: 4px; width: fit-content; }
    h1 { font-size: 48px; margin: 28px 0 12px; line-height: 1.15; }
    h2 { font-size: 26px; font-weight: 400; opacity: 0.85; margin: 0 0 28px; }
    p { font-size: 24px; line-height: 1.65; }
    .graphic { width: 100%; height: 280px; border-radius: 12px; background: rgba(128,128,128,0.12); display: flex; align-items: center; justify-content: center; }
    .footer { display: flex; justify-content: space-between; font-size: 20px; opacity: 0.7; border-top: 2px solid rgba(128,128,128,0.3); padding-top: 18px; }
  </style>
</head>
<body>
  <div class="plate">
    <div>
      <div class="badge">PLATE ${i + 1} / ${pages.length}</div>
      <h1>${p.title}</h1>
      <h2>${p.subtitle}</h2>
      <p>${p.desc}</p>
    </div>
    <div class="graphic">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 200" width="420" height="200">
        <rect x="20" y="20" width="380" height="160" rx="14" fill="none" stroke="${p.accent}" stroke-width="4"/>
        <circle cx="${100 + i * 70}" cy="100" r="46" fill="${p.accent}" fill-opacity="0.28" stroke="${p.accent}" stroke-width="3"/>
        <text x="210" y="108" text-anchor="middle" font-size="28" font-weight="700" fill="${p.fg}">FXL Page ${i + 1}</text>
      </svg>
    </div>
    <div class="footer">
      <span>Fixed-Layout EPUB 3</span>
      <span>800 × 1000 px</span>
    </div>
  </div>
</body>
</html>`;
    zip.addFile(`OEBPS/${p.href}`, Buffer.from(xhtml, 'utf8'));
  }

  const navXhtml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><meta charset="utf-8" /><title>Contents</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Contents</h1>
    <ol>
      ${pages.map(p => `<li><a href="${p.href}">${p.title}</a></li>`).join('\n      ')}
    </ol>
  </nav>
  <nav epub:type="page-list" id="page-list" hidden="hidden">
    <ol>
      ${pages.map((p, i) => `<li><a href="${p.href}">${i + 1}</a></li>`).join('\n      ')}
    </ol>
  </nav>
</body>
</html>`;
  zip.addFile('OEBPS/nav.xhtml', Buffer.from(navXhtml, 'utf8'));

  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="fxlid" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="fxlid">urn:uuid:edge-legacy-fxl-fixture-2026</dc:identifier>
    <dc:title>Fixed-Layout Atlas (FXL Test)</dc:title>
    <dc:creator>Legacy Edge Parity Suite</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-12-19T00:00:00Z</meta>
    <meta property="rendition:layout">pre-paginated</meta>
    <meta property="rendition:spread">landscape</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="cover" href="Images/cover.svg" media-type="image/svg+xml" properties="cover-image"/>
    ${pages.map(p => `<item id="${p.id}" href="${p.href}" media-type="application/xhtml+xml"/>`).join('\n    ')}
  </manifest>
  <spine>
    <itemref idref="p1" properties="page-spread-left"/>
    <itemref idref="p2" properties="page-spread-right"/>
    <itemref idref="p3" properties="page-spread-left"/>
    <itemref idref="p4" properties="page-spread-right"/>
  </spine>
</package>`;
  zip.addFile('OEBPS/content.opf', Buffer.from(opf, 'utf8'));

  fs.mkdirSync(FIXTURES_DIR, { recursive: true });
  zip.writeZip(outPath);
  return outPath;
}

function buildRtlFixture() {
  const outPath = path.join(FIXTURES_DIR, 'rtl-sample.epub');
  const zip = new AdmZip();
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

  const paraAr1 = 'يُعدّ قارئ الكتب الإلكترونية المدمج في متصفح Microsoft Edge الكلاسيكي تجربة قراءة متميزة تدعم النصوص العربية والاتجاه من اليمين إلى اليسار بشكل أصيل، حيث تبدأ الصفحات من اليمين وتنتقل نحو اليسار بسلاسة تامة كما في الكتب المطبوعة التقليدية.';
  const paraAr2 = 'في هذا الفصل الاختباري، نتحقق من أن محرك BookViewer يفعّل الصنف الجذري msbooks-rtl تلقائياً، وأن مفتاح السهم الأيسر يتقدم إلى الصفحة التالية، بينما يعود مفتاح السهم الأيمن إلى الصفحة السابقة بدقة متناهية.';
  const paraAr3 = 'تدعم الطباعة الرقمية الحديثة تقسيم الأعمدة من اليمين إلى اليسار مع الحفاظ الكامل على الهوامش وتنسيق الفقرات والبحث الكامل في النص والإشارات المرجعية.';

  const ch1Body = `
    <h1>الفصل الأول: القراءة من اليمين إلى اليسار</h1>
    ${Array.from({ length: 12 }, (_, i) => `<p><strong>(${i + 1})</strong> ${i % 2 === 0 ? paraAr1 : paraAr2}</p>`).join('\n    ')}
  `;
  const ch2Body = `
    <h1>الفصل الثاني: التحقق من تخطيط الأعمدة</h1>
    ${Array.from({ length: 10 }, (_, i) => `<p><strong>(${i + 1})</strong> ${i % 2 === 0 ? paraAr3 : paraAr1}</p>`).join('\n    ')}
  `;

  const wrapRtl = (title, body) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" dir="rtl" xml:lang="ar">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    body { direction: rtl; font-family: "Segoe UI", "Tahoma", serif; line-height: 1.85; font-size: 18px; }
    h1 { border-bottom: 1px solid #ccc; padding-bottom: 0.3em; }
    p { margin: 0.8em 0; }
  </style>
</head>
<body dir="rtl">
${body}
</body>
</html>`;

  zip.addFile('OEBPS/Text/rtl1.xhtml', Buffer.from(wrapRtl('الفصل الأول', ch1Body), 'utf8'));
  zip.addFile('OEBPS/Text/rtl2.xhtml', Buffer.from(wrapRtl('الفصل الثاني', ch2Body), 'utf8'));

  const navXhtml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" dir="rtl" xml:lang="ar">
<head><meta charset="utf-8" /><title>الفهرس</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>الفهرس</h1>
    <ol>
      <li><a href="Text/rtl1.xhtml">الفصل الأول: القراءة من اليمين إلى اليسار</a></li>
      <li><a href="Text/rtl2.xhtml">الفصل الثاني: التحقق من تخطيط الأعمدة</a></li>
    </ol>
  </nav>
</body>
</html>`;
  zip.addFile('OEBPS/nav.xhtml', Buffer.from(navXhtml, 'utf8'));

  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="rtlid" xml:lang="ar">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="rtlid">urn:uuid:edge-legacy-rtl-fixture-2026</dc:identifier>
    <dc:title>كتاب تجريبي (RTL Test)</dc:title>
    <dc:creator>Legacy Edge Parity Suite</dc:creator>
    <dc:language>ar</dc:language>
    <meta property="dcterms:modified">2026-12-19T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="rtl1" href="Text/rtl1.xhtml" media-type="application/xhtml+xml"/>
    <item id="rtl2" href="Text/rtl2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine page-progression-direction="rtl">
    <itemref idref="rtl1"/>
    <itemref idref="rtl2"/>
  </spine>
</package>`;
  zip.addFile('OEBPS/content.opf', Buffer.from(opf, 'utf8'));

  fs.mkdirSync(FIXTURES_DIR, { recursive: true });
  zip.writeZip(outPath);
  return outPath;
}

function buildAllFixtures() {
  const fxlPath = buildFixedLayoutFixture();
  const rtlPath = buildRtlFixture();
  return { fxlPath, rtlPath };
}

if (require.main === module) {
  const res = buildAllFixtures();
  console.log('[Fixtures] Created:', res.fxlPath);
  console.log('[Fixtures] Created:', res.rtlPath);
}

module.exports = { buildAllFixtures, buildFixedLayoutFixture, buildRtlFixture, FIXTURES_DIR };
