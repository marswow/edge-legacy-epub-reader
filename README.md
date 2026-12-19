# Edge Legacy EPUB Reader（旧版 Edge 经典 EPUB 阅读器独立版）

将 **Windows 10 旧版 Microsoft Edge（EdgeHTML 内核时期）** 原生内置的 EPUB 阅读器核心完整提取并封装，在现代浏览器或桌面独立应用窗口中还原经典的原生阅读体验。

> [!NOTE]
> **更新说明：随心所欲 · 随机更新**
>
> 本项目纯属怀旧与兴趣驱动的个人自用归档项目，**更新完全随心所欲、随机掉落**：
> - 没有固定更新周期，没有 Roadmap，也没有 SLA；
> - 可能某天灵感来了爆改一整天，也可能半年躺平一次不动；
> - 如果你发现了 Bug 或想要新功能，欢迎提 Issue / PR，但作者大概率看心情处理，建议直接 Fork 自行折腾。

---

## 核心特性

- **原版引擎原样保留**：`public/Assets/BookViewer/` 下的 `bookviewer.js`（570 KB）、`bookviewer.css`（104 KB）、`bookcontent.css`（89 KB）及 MDL2 图标字体直接提取自 Windows 10 (1909) `Microsoft.MicrosoftEdge_8wekyb3d8bbwe`，**零字节修改**。
- **流式 / 固定版式 / RTL 全类型支持**：
  - 流式 EPUB 2 / EPUB 3：宽屏双页对开、窄窗单页、支持手动切换自动 / 单页 / 双页布局；
  - 固定版式（Fixed-Layout / `pre-paginated`）：自动切换专属缩放、适应页面 / 适应宽度、单双页切换工具栏；
  - 从右向左（RTL）书籍：自动启用 `msbooks-rtl`，翻页方向自动反转。
- **完整阅读与学习功能**：
  - 目录树预扫描百分比跳转、EPUB 3 `page-list` 页码直达（Go-to-Page）、跨章锚点跳转与历史前进/后退；
  - EPUB 3 脚注模态弹窗、高清图片 / 内联 SVG / 表格弹窗真实缩放；
  - 10 档字号、宽松文本间距、6 种字体预设、11 种主题（默认 / 米黄 / 柔和灰 / 深黑保原色 / 学习工具护眼色）；
  - **离线 NLX 学习工具**：音节拆分（`syl·la·bles`）、名词 / 动词 / 形容词 12 色标注及词性标签（`n / v / adj`）；
  - 全书检索（`Ctrl+F`）及高亮跳转；
  - 划词四色荧光高亮、下划线、批注笔记、引用分享、叠放批注上下条切换与书签管理；
  - 大声朗读（基于浏览器 Web Speech API 对接原版 `ReadOutLoudViewModel`），支持语速与语音选择；
  - 本地书架与数据持久化（阅读进度 CFI、书签、笔记、高亮与偏好均保存在本地 `data/` 目录）。

---

## 环境要求

- **Node.js** `>= 18.0.0`（运行测试套件需 Node 22+ 或内置 `WebSocket` 的版本，推荐 Node 24 LTS）
- **浏览器**：Microsoft Edge 或 Google Chrome（用于 `--open-app` 独立应用窗口模式及自动化测试）

---

## 使用方法

### 1. 克隆并安装依赖

```bash
git clone https://github.com/marswow/edge-legacy-epub-reader.git
cd edge-legacy-epub-reader
npm install
```

> 项目仅依赖一个轻量纯 JS 包 `adm-zip`，无需编译原生模块。

### 2. （可选）生成示例测试电子书

```bash
npm run sample
```

会自动生成并导入一本中英双语 EPUB 3 示例书（包含页码表、PNG 插图、SVG、表格、脚注与跨章链接），方便开箱即测。

### 3. 启动阅读器

- **方式 A：独立桌面应用窗口（推荐）**
  ```bash
  npm run start:app
  ```
  或直接双击项目根目录的 `start.bat`。

- **方式 B：仅启动本地 Web 服务**
  ```bash
  npm start
  ```
  启动后在浏览器访问 `http://127.0.0.1:18420`。

- **方式 C：直接拖放或命令行导入本地 `.epub`**
  - 将任意无 DRM 的 `.epub` 文件**直接拖放到 `start.bat` 图标上**，即可自动导入并打开；
  - 打开书架页面后，也可直接将 `.epub` 拖入窗口或点击“导入 EPUB 电子书”；
  - 命令行导入并启动：
    ```bash
    node server/index.js --open-app "D:\Books\example.epub"
    ```

- **自定义端口**
  ```bash
  node server/index.js --port 19000
  ```

### 4. `.epub` 文件关联与 Chrome / Edge 浏览器扩展

本项目支持**两种 `.epub` 文件关联方式**（均仅写入当前用户 `HKCU` 注册表，**无需管理员权限**，可随时一键卸载）：

#### 方式一：独立执行程序关联（推荐）

- 项目内置原生无黑框启动器 `launcher/EdgeLegacyEpub.exe`（嵌入原版蓝白书本图标 `EdgeLegacyEPUB.ico`，可运行 `npm run build:launcher` 从 `launcher/EdgeLegacyEpub.cs` 重新编译）。
- 直接双击根目录的 **`associate-app.bat`**（或执行 `npm run assoc:app`）。
- 在弹出的 Windows「设置 → 应用 → 默认应用 → `.epub`」中，选择 **Edge Legacy EPUB Reader (独立程序)**。
- 之后双击任意 `.epub` 即可无黑框弹出独立应用窗口打开，且自动复用已在运行的本地服务（不会端口冲突）。

#### 方式二：Chrome / Edge 浏览器文件关联 + MV3 扩展插件

1. **安装扩展插件（`extension/` 目录，Manifest V3）**：
   - 打开 `edge://extensions`（Edge）或 `chrome://extensions`（Chrome）；
   - 打开右上角「**开发者模式**」；
   - 点击「**加载解压缩的扩展**」，选择项目根目录下的 `extension\` 文件夹（也可使用打包好的 `dist/edge-legacy-epub-extension.zip`，运行 `npm run build:ext` 可重新生成）；
   - 点击该扩展的「**详情**」，务必开启「**允许访问文件网址 (Allow access to file URLs)**」。
2. **注册浏览器 `.epub` 文件关联**：
   - 双击根目录的 **`associate-browser.bat`**（按提示选择 Edge 或 Chrome，或执行 `npm run assoc:browser`）；
   - 在弹出的 Windows「默认应用」中选定 **Edge Legacy EPUB Reader (Microsoft Edge / Google Chrome 扩展模式)**。
3. **双模式自动切换**：
   - 当本机服务（`127.0.0.1:18420`）**运行中**：扩展自动导入并在 **100% 原版 570KB BookViewer 引擎** 中打开（书架、进度、书签、笔记与桌面端完全互通）；
   - 当本机服务**未启动**：扩展自动切换至内置的**零后端离线 EPUB 阅读器**（支持单/双页排版、目录、字号、四色主题、行距、全书检索、书签与阅读进度保存）；
   - 也可以在扩展设置页手动固定模式，或开启「自动接管网页 `.epub` 链接」、右键 `.epub` 链接选择“使用 Edge 经典 EPUB 阅读器打开”。

#### 一键卸载文件关联

双击根目录的 **`unassociate.bat`**（或执行 `npm run assoc:remove`）即可清理所有注册表项。

> 提示：在书架页面右上角点击「**文件关联与扩展**」按钮，可随时查看当前关联状态并一键复制扩展目录路径。

### 5. 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `←` / `→`、`PageUp` / `PageDown`、`Space` | 上一页 / 下一页（RTL 书籍自动反转方向） |
| `Home` / `End` | 跳到全书开头 / 结尾 |
| `Ctrl + PageUp` / `Ctrl + PageDown` | 上一章 / 下一章 |
| `Alt + ←` / `Alt + →` | 跨章跳转历史后退 / 前进 |
| `Ctrl + F` | 在书中查找 |
| `Ctrl + Shift + D` | 添加 / 移除当前页书签 |
| `Ctrl + Shift + Y` | 显示 / 隐藏阅读工具栏 |
| `Ctrl + +` / `Ctrl + -` | 放大 / 缩小（或调整 FXL 缩放） |
| `Esc` | 关闭当前弹窗 / 侧边栏 / 批注框 |

### 6. 本地数据说明

所有导入的 `.epub` 文件、阅读进度、书签、高亮、笔记和阅读偏好都会保存在项目根目录的 `data/` 文件夹下（该目录已加入 `.gitignore`，不会提交到仓库）：

- `data/library.json`：书架索引与进度
- `data/preferences.json`：全局阅读偏好
- `data/books/<bookId>/`：图书原文件及该书的 `userdata.json`

如需更换数据目录，可设置环境变量 `EDGE_EPUB_DATA_DIR`。

---

## 自动化 1:1 原版对照测试

项目内置零额外依赖的端到端测试套件（通过 CDP 驱动本机无头 Chrome / Edge 对流式、固定版式 FXL、右向左 RTL 三类 EPUB 3 样本执行 22 项核心用例验证）：

```bash
npm test
```

> 运行 `npm run fixtures` 可单独重新生成 `tests/fixtures/` 下的固定版式与 RTL 测试样本。

---

## 技术架构

```text
edge-legacy-epub-reader/
├── public/
│   ├── index.html                  # 仿原版书架与阅读器 Fluent XAML 外壳页面
│   ├── Assets/
│   │   ├── BookViewer/
│   │   │   ├── js/bookviewer.js    # 原版 570 KB 引擎（原样未修改）
│   │   │   ├── js/edgehtml-compat.js # EdgeHTML → Chromium 分页/弹窗/FXL/RTL 兼容适配层
│   │   │   ├── css/bookviewer.css  # 原版样式（原样未修改）
│   │   │   ├── css/bookcontent.css # 原版内容排版样式（原样未修改）
│   │   │   └── css/compat-overrides.css # 极简 Chromium 兼容样式覆写
│   │   └── Fonts/                  # 原版 ReadMDL2 / BrowserMDL 图标字体
│   └── shell/                      # 双向协议桥接、外壳交互、中英 i18n、离线 NLX 引擎
├── server/
│   ├── index.js                    # HTTP 虚拟流式路由与 REST API
│   ├── epub-parser.js              # Node.js EPUB 2/3 解析器（复刻原版 EdgeContent.dll）
│   └── data-store.js               # 本地 JSON 持久化存储
├── scripts/                        # 示例书与测试样本生成脚本
├── tests/                          # 22 项 1:1 对照自动化测试套件与测试样本
├── extension/                  # Chrome / Edge Manifest V3 双模式浏览器扩展
├── launcher/                   # 原生无黑框 Windows 启动器 (EdgeLegacyEpub.exe / .cs / .vbs)
├── dist/                       # 打包好的离线扩展 zip (edge-legacy-epub-extension.zip)
├── associate-app.bat           # 一键注册独立执行程序 (.epub) 文件关联
├── associate-browser.bat       # 一键注册 Edge / Chrome 浏览器 (.epub) 文件关联
├── unassociate.bat             # 一键卸载 .epub 文件关联
└── start.bat                   # Windows 一键启动 / 拖放导入脚本
```

---

## 声明

- **维护声明**：再次强调，本项目**完全随心所欲、随机更新**，不承诺持续维护或问题修复。
- **资产来源声明**：`public/Assets/` 中提取的旧版 Microsoft Edge `BookViewer` 核心脚本、样式与字体版权归 Microsoft Corporation 所有，本项目仅用于个人怀旧、学习研究与兼容性演示。请勿用于商业用途。
- **兼容层与外壳代码**：`server/`、`public/shell/`、`edgehtml-compat.js`、`scripts/`、`tests/` 为独立编写的适配与外壳代码，按“原样（AS-IS）”提供，不作任何担保。
