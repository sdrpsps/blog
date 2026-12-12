# 晨光暖纸 · Apple HIG 博客设计与开发规范 (Warm Sunlit Apple-Style Guide)

本博客项目基于 Astro 构建，整体视觉、排版、交互与配色体系依据 **Apple Human Interface Guidelines (`apple-design` skill)** 重新设计，核心基调为**「温暖明亮、克制通透、细节动效」**。在后续所有页面开发、样式调整与功能迭代中，请严格遵守以下规范。

---

## 1. 核心设计哲学与双层架构 (Architecture & Principles)

- **温暖明亮的叙事感 (Warm Sunlit Editorial)**：以晨光暖纸作为主视觉基调，通过高纯度暖白卡片与浅米色背景的微弱明度差建立空间层次，避免刺眼的纯白冷感或沉重阴影。
- **双层空间架构 (`materials.md › Liquid Glass`)**：
  1. **内容层 (Content Layer)**：首页、文章列表、正文阅读区、归档与关于页均使用**不透明或标准暖色背景**（`--bg-grouped`、`--bg-cell`），**严禁在正文或内容卡片后使用 Liquid Glass 或毛玻璃模糊**。
  2. **控制与导航层 (Control & Navigation Layer)**：仅顶部浮动导航栏、移动端底部导航栏、浮动目录胶囊使用 **Liquid Glass** 材质，悬浮于内容层之上。
- **同心圆角规范 (`live-activities.md › Creating Live Activity layouts`)**：嵌套圆角遵循同心递减关系——外层容器 `22px`、中层卡片 `14px`、内嵌标签与按钮 `10px`。
- **克制留白与细线分割**：不使用 `shadow-lg` 等重阴影或霓虹渐变；仅使用 `1px` 低透明度暖色分割线（`--separator`）与充足内边距营造呼吸感。
- **元素自明、零冗余说明 (`buttons.md › Content` & `writing.md`)**：
  - **去掉多余的说明文字**：不在按钮、标签或控件旁堆砌解释性副标题、提示语（如「点击这里…」「用于…」）或装饰性微文案；页面本身的结构与视觉层级即可传达信息。
  - **一眼可辨的控件形态**：可点击按钮必须具备明确的视觉交互特征（填充色、边框或胶囊形态）+ **动词开头**的直白标签（如「阅读文章」「查看全部」「筛选标签」「返回顶部」），让人一眼认出它是什么按钮、按下后会发生什么；禁止将纯装饰元素做成按钮外观，也禁止使用含义模糊的孤立图标按钮（确需纯图标时必须使用通用符号并附带无障碍 `aria-label`）。

---

## 2. 温暖明亮配色方案 (Color System & Verified Contrast)

沿用 Apple 语义化 Token 命名（`color.md › Specifications › System colors`），所有文本与背景组合均通过 `apple-design` 对比度脚本校验，**全部满足 WCAG >= 4.5:1**（正文主文字达到 15:1+）。

### 2.1 浅色模式（主调 · 晨光暖纸 Sunlit Linen）

| Token | 色值 | 语义与用途 | 对比度校验 |
| :--- | :--- | :--- | :--- |
| `--bg-grouped` | `#FAF6F0` | 页面主背景（温暖晨光米白） | — |
| `--bg-cell` | `#FFFFFF` | 分组卡片、列表行、文章容器底色 | — |
| `--bg-elevated` | `#FFFDF9` | 代码块、引用块、次级浮层底色 | — |
| `--label` | `#1F1A17` | 主要文字、标题（暖浓缩咖啡墨色） | 16.01:1 (on `#FAF6F0`) / 17.24:1 (on `#FFFFFF`) |
| `--label-2` | `#5C4D44` | 次要正文、摘要、导语文字 | 7.50:1 (on `#FAF6F0`) |
| `--label-3` | `#6B5B51` | 日期、阅读时长、页脚辅助信息 | 6.48:1 (on `#FFFFFF`) |
| `--accent` | `#C85A32` | 暖柿红 / 陶土橘（焦点环、装饰点、进度条） | — |
| `--accent-fill` | `#B84B24` | 显眼主按钮背景（搭配 `#FFFFFF` 文字） | 5.16:1 (`#FFFFFF` on `#B84B24`) |
| `--accent-text` | `#A9411D` | 正文链接、当前激活标签文字 | 5.64:1 (on `#FAF6F0`) / 6.07:1 (on `#FFFFFF`) |
| `--fill-2` | `rgba(200, 90, 50, 0.08)` | 标签底色、悬停微光填充、选中胶囊背景 | — |
| `--separator` | `rgba(56, 44, 37, 0.08)` | `1px` 细分割线与极轻边框 | — |
| `--glass-bg` | `rgba(250, 246, 240, 0.72)` | 顶部导航与浮动控件 Liquid Glass 底色 | — |
| `--glass-border` | `rgba(255, 255, 255, 0.65)` | Liquid Glass 顶部镜面高光内描边 | — |

### 2.2 深色模式（夜间伴读 · 暖炭微光 Warm Charcoal）

遵循 `dark-mode.md › Best practices`：默认跟随系统 `prefers-color-scheme: dark`，切换时使用平滑过渡而非生硬闪烁。

| Token | 色值 | 语义与用途 | 对比度校验 |
| :--- | :--- | :--- | :--- |
| `--bg-grouped` | `#141210` | 夜间主背景（暖炭黑，避免纯黑刺眼） | — |
| `--bg-cell` | `#1E1B18` | 分组卡片与文章容器底色 | — |
| `--bg-elevated` | `#26221E` | 代码块、引用块底色 | — |
| `--label` | `#F5EFE8` | 主要文字（暖羊皮纸白） | 16.37:1 (on `#141210`) / 15.01:1 (on `#1E1B18`) |
| `--label-2` | `#C2B5AA` | 次要正文、摘要 | 9.33:1 (on `#141210`) |
| `--label-3` | `#A39589` | 日期、辅助信息 | 5.89:1 (on `#1E1B18`) |
| `--accent` | `#F08A5D` | 暖杏橘强调色 | — |
| `--accent-fill` | `#F08A5D` | 主按钮背景（搭配 `#141210` 深色文字） | 7.56:1 (`#141210` on `#F08A5D`) |
| `--accent-text` | `#F49B74` | 链接与高亮文本 | 8.71:1 (on `#141210`) / 7.99:1 (on `#1E1B18`) |
| `--fill-2` | `rgba(240, 138, 93, 0.14)` | 标签底色、悬停微光填充 | — |
| `--separator` | `rgba(245, 239, 232, 0.09)` | `1px` 细分割线 | — |
| `--glass-bg` | `rgba(20, 18, 16, 0.72)` | 夜间 Liquid Glass 底色 | — |
| `--glass-border` | `rgba(255, 255, 255, 0.12)` | 夜间 Liquid Glass 镜面描边 | — |

---

## 3. 排版规范 (Typography)

依据 `typography.md` 与 `tokens.md`：

- **字体栈 (`typography.md › Using system fonts`)**：不强制阻塞首屏加载外部超大字体文件。
  - 正文无衬线：`system-ui, -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`
  - 展示标题衬线：`"Songti SC", "Noto Serif CJK SC", "Noto Serif SC", Georgia, serif`（或轻量子集化的「霞鹜文楷 Lite」）
  - 等宽代码/日期：`"SFMono-Regular", ui-monospace, Menlo, Consolas, monospace`
- **字号与行高**：
  - 使用 `rem`（基准 `16px`）支持系统缩放，正文保持 `1.0625rem` (`17px`)，行高 `1.75 - 1.8`，段落底边距 `1.5rem`。
  - 标题层级参考 Apple Dynamic Type：Large Title `2.125rem+`、Title 1 `1.75rem`、Title 2 `1.375rem`、Headline `1.0625rem` (Semibold)。
  - **字重红线**：小字号文本（`< 16px`）**严禁使用 Ultralight、Thin、Light (100–300)**，最低保持 Regular (`400`)，强调使用 Semibold (`600`)。

---

## 4. 全站页面布局与交互设计 (Page-by-Page Layout)

依据 `layout.md › Adaptability`，以 **`900px`** 作为窄屏（iOS 风格）与宽屏（macOS 风格）的布局切换断点：

### 4.1 全局导航与页脚
- **顶部浮动 Liquid Glass 导航栏**：`backdrop-filter: blur(20px) saturate(180%)`，包含首页、文章、归档和关于四个导航链接。半透明胶囊标记当前路由，切换页面时滑到对应链接。移动端底栏共用这套选中态。
- **移动端适配 (`< 900px`)**：遵循 `accessibility.md › Mobility` 与 `buttons.md › Best practices`，所有可点击导航、标签、按钮的触控热区**不得小于 `44 × 44 px`**，并预留 `env(safe-area-inset-*)` 安全区。
- **移动端底栏**：外框与选中项都用 `--radius-pill`，选中图标与文字使用 `--dock-accent`。圆形目录按钮固定在视口右下角，底栏为它留出空间，宽度充足时底栏独立居中。按钮在 `768px` 以下与底栏等高，`768–899px` 时缩至 `48px` 避开正文。两者共享玻璃底色、边缘高光与轻投影。底栏收起时同步移除底部渐变模糊，减少透明度或提高对比度时使用实色底。

### 4.2 首页 (`/`)
- **Hero 晨光叙事区（克制、去装饰化）**：**移除纯装饰性的几何同心圆**，让文字与内容成为视觉主角。宽屏（`>= 900px`）采用左主右辅的轻盈双栏（`1.4fr : 1fr`，窄屏自动折叠为单栏）：
  - **左侧主叙事**：包含作者标识、主标题、简短导语与**至多 1 个**显眼主按钮（`--accent-fill`，圆角 `10px`，动词标签如「阅读文章」）。
  - **右侧低调功能卡（「最新一篇」）**：不放无意义插画，仅放置一张安静的 `--bg-cell` 暖白小卡（`14px` 圆角、`1px` `--separator` 描边、无重阴影），展示最近一篇文章的日期（等宽 `--label-3`）、标题与 `1` 行摘要，整卡可点击直达该文章——一眼可知其作用，绝不抢眼。
- **最近文章分组列表**：采用 Apple **Inset Grouped List** 风格——`--bg-cell` 纯白暖卡容器（圆角 `14px`–`22px`，`1px` `--separator` 描边），内部文章行以 `1px` 分割线隔开，左侧日期（等宽字体 `--label-3`）、中间标题与两行摘要、右侧标签胶囊与轻量箭头。

### 4.3 文章列表与标签筛选 (`/posts`)
- **Segmented / Pill 标签筛选器**：使用 `--fill-2` 胶囊按钮排列，选中项切换为 `--bg-cell` + `--accent-text` 高对比文字，禁止仅用颜色区分状态（需配合边框或加粗）。
- **列表密度**：每行保留充足上下留白（`min-height: 96px`），最多展示 2 行摘要，保持视觉清爽。

### 4.4 文章详情页 (`/posts/[slug]`)
- **文章页头**：标题下依次显示可选摘要、日期和可点击的胶囊标签。胶囊继承日期行字号与行高，单行高度约 `2em`，窄屏由外层链接保留 `44 × 44 px` 触控范围。发布日期直接显示 `YYYY.MM.DD`。同日更新省略，跨日追加「· 更新于 MM.DD」，跨年保留更新年份。日期沿用全站 `formatDay`，结构化数据保留完整发布时间与修改时间。
- **阅读导航**：公开文章页下滑 `64px` 收起宽屏顶栏或窄屏底栏，上滑 `80px` 或回到顶部 `32px` 内时恢复，键盘焦点进入导航时保持可见。两端滑入、滑出均为 `320ms`，窄屏底部模糊层同步淡入淡出。宽屏章节跳转预留顶栏高度，右侧吸顶目录保持原位。窄屏目录按钮独立保留。正文末尾提供「返回文章列表」和「返回顶部」。
- **舒适阅读列**：正文容器最大宽度 `68ch`（约 `720px`）居中排布，保证每行约 35–42 个汉字的最佳阅读跨度。
- **代码块与引用块**：使用 `--bg-elevated` 底色、`14px` 圆角与 `1px` `--separator` 边框；引用块左侧使用 `3px` `--accent` 暖橘竖线。
- **评论区**：通过原生 Web Component (`<giscus-widget>`) 延迟加载，不阻塞首屏渲染。

### 4.5 归档 (`/archive`) 与关于 (`/about`)
- **归档页**：按年份分组的 Inset Grouped 卡片，年份标题采用 Sticky 吸顶或左侧独立栏位，条目内仅保留「月-日 + 标题」。
- **关于页**：个人简介卡片 + 联系方式/友链分组列表，保持全站统一的暖白卡片与克制排版。

---

## 5. 藏在细节里的微动效规范 (Subtle Micro-Interactions)

所有动画必须**克制、不抢眼、服务于空间感与操作反馈**，并遵循 `tokens.md` 曲线与无障碍要求：
- **核心缓动与时长**：
  - 结构过渡（面板、胶囊指示器、页面切换）：`0.32s` `cubic-bezier(0.32, 0.72, 0, 1)`（Apple 弹簧减速曲线）。
  - 即时交互（hover 变色、箭头微移）：`150ms` `cubic-bezier(0.4, 0, 0.2, 1)`。
  - **强制降级**：所有动画必须包裹在 `@media (prefers-reduced-motion: no-preference)` 中（或显式提供 `@media (prefers-reduced-motion: reduce)` 关闭位移与持续动画）。
- **五大细节动效清单**：
  1. **阅读进度极细金线**：宽屏文章详情页在视口顶部保留 `2px` 高、随阅读百分比延伸的 `--accent` 暖橘细线（优先用 CSS 滚动时间轴与 `animation-range-end`，不支持时用 JS 降级）。窄屏有目录时用目录按钮的进度环展示。两端在正文末尾进入视口时达到 `100%`，文末导航、评论和页脚不计入阅读长度。
  2. **Hero 轻柔入场与低存在感微光**：不使用持续自转或鼠标光斑追踪等炫技特效；Hero 区域仅在首次进入时做极克制的 `8px` 轻柔淡入（`0.32s`），右侧「最新一篇」卡片悬停时仅产生极其轻微的边框提亮与 `↗` 箭头位移。
  3. **列表行渐进浮现与箭头弹簧微移**：文章列表项进入视口时做 `8px` 向上位移 + `0 → 1` 淡入；悬停 `.post-row` 时，整行背景微妙过渡，右侧 `↗` 箭头执行 `transform: translate(3px, -3px)` 轻巧位移。
  4. **按钮触觉按压反馈**：所有主按钮与标签胶囊在 `:active` 时执行 `transform: scale(0.975)`，配合 `120ms` 回弹，提供原生 iOS/macOS 般的按压确认感。
  5. **View Transitions 无感页面切换**：启用 Astro 原生 `<ClientRouter />`（或 CSS `@view-transition { navigation: auto; }`），实现跨页面 `250ms` 柔和交叉淡入淡出，避免硬刷新闪烁。

---

## 6. 性能与工程约束

- 首页、列表、归档和关于页保持轻量。文章的标题、正文、图注、目录、公式与 SEO 由 Astro 服务端渲染。无交互的文章不加载 React。
- 文章标题与正文聚焦时不显示整圈描边，保留标题下划线和正文插入光标。拖动组件分隔条时仅在工作区内禁用文字选择，松开后两侧恢复正常选择。
- 使用纯 Markdown 和项目解析器。优先用 `> [!details: 标题]`、`[!video: 说明](<https://example.com/v.mp4>)`。交互用顶层独立段落 `[!react-component](demo)`，将 `tsx react-component=demo` 和可选 `css react-component=demo` 围栏集中在文末。
- 组件在独立工作区中编辑并实时预览，完成后源码和此处设置一起进入编辑稿并可整组撤销，取消不写回。独立演示用不同标识，共用算法时在同一份 TSX 中导出多个组件。改共享定义后检查所有引用，手动重新运行仅重置当前实例。
- 保存时静态编译校验，阅读页靠近视口才用共享 React 挂载，禁止向读者打包编译器和 Monaco。Shadow DOM 只隔离样式，预览会运行同页可信代码。
- 调整颜色或组件后用 `.agents/skills/apple-design/scripts/contrast.mjs` 验证新增组合达到 4.5:1，并检查深浅色与 900px 断点两侧的布局及控制台。

## 7. 文章协作与 Agent 能力同步

任何写作、编辑、审核先读 `public/skills/learning-notes.md`。尊重原意，保留真实误区，区分教学简化与生产实现。只要求审核时只读完整 Markdown 和文末源码，给出位置、依据和建议，不改稿、不保存、不发布。明确要求改稿时才读取最新 draft，保留未发布改动，按 draftVersion 保存含文末定义的完整 Markdown，检查 diagnostics，站主发布。组件错误允许存草稿，阻止发布和恢复。

调整 Markdown 解析、版本或 Agent 接口时，同步更新根 `AGENTS.md`、本文件、`public/skills/learning-notes.md`、`README.md`、`src/lib/mcp.ts` 的初始化说明、工具及 `blog://guide/writing` 和 `blog://guide/react-components` 两份资源、`public/openapi.yaml` 和相关测试。用真实解析器验证示例，运行 `pnpm test`、`pnpm check` 和 `pnpm build`。
