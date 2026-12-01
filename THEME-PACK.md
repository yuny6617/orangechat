# 橘瓣美化包（ThemePack）接口方案

一个文件打通所有外观自定义：配色、字体、气泡、思考链、聊天背景、透明度、插图。

## 已实现什么

| 层 | 改动 | 作用 |
|---|---|---|
| 包格式 | `app/lib/theme-pack/schema.ts` | zod 校验的 `.themepack.json`，字段全可选、带版本号 |
| 编译器 | `app/lib/theme-pack/compiler.ts` | 把包编译成 light/dark 两段 CSS + @font-face |
| 存储/导入 | `app/lib/theme-pack/storage.ts` | 包列表、激活态、应用、display 设置写后端 |
| UI | `app/components/theme-pack-dialog.tsx` | 导入 / 应用 / 导出 / 删除 |
| 入口 | `conversation-sidebar.tsx` | 配色下拉里新增「美化包」 |
| CSS 变量消费 | `app/app.css` + 3 个组件 | 气泡透明度/圆角、思考链、聊天背景真正生效 |
| 示例包 | `theme-packs/example-xuanpaper.themepack.json` | 可直接导入验证 |
| 后端补丁 | `backend-patch/README.md` | 让包里的字号比例等 display 设置写入 App |

## 设计原理：以 CSS 变量为唯一总线

前端所有外观都走 CSS 变量（Tailwind v4 `@theme` 已把 `--primary` 等映射到 `bg-primary` 等工具类）。因此一个美化包**本质上就是一组 CSS 变量声明**：

- 标准 token（`--background`、`--primary`、`--sidebar` …）→ 复用现有主题通道，零改动全局生效。
- 扩展 token（`--bubble-user-opacity`、`--thinking-bg`、`--chat-bg-image` …）→ 我在 `app.css` 里新增并让组件消费，默认值等于原生外观，所以不装包时界面不变。
- 字体 → `--font-sans/serif/mono` + `@font-face` data URL，自包含不依赖网络。

导入路径：**包 → 编译成 `:root[data-theme="custom"]` 作用域的 CSS → 复用已有的 `setCustomThemeCss`**。这一步是关键——不需要改任何业务组件的取色逻辑，也不会污染其他主题。

## 两类设置的边界

| 类别 | 字段 | 存储位置 | 是否需要后端补丁 |
|---|---|---|---|
| 外观（Web 本地） | 颜色/字体/气泡/思考链/背景/透明度 | localStorage → style 注入 | 否 |
| 显示设置（App） | fontSizeRatio / showThinkingContent / autoCloseThinking / showUserAvatar / showModelName | Kotlin `SettingsStore`，SSE 推送 | **是**（`POST /api/settings/display`） |

不装后端补丁时：外观照常生效，只是 display 字段会提示「需后端支持」。

## 如何导入

侧边栏底部调色板图标 → 「美化包」→「导入美化包文件」，选择 `.themepack.json`（也接受 `.json`），选中后点「应用」。

## 如何把 ReDen 的 `.red` 主题包转成这个格式

Reeden 的 `.red` 本质是 zip，里面是 `theme.json` + 图片资源。转换思路：

1. 解压 `.red`，读出主题 JSON 里的配色字段（应用主题色、强调色、背景色、卡片色等）。
2. 把颜色映射进 `modes.light.tokens` / `modes.dark.tokens`：
   - Reeden 应用主题主色 → `primary` / `sidebar-primary`
   - 背景色 → `background` / `card` / `sidebar`
   - 前景/文字色 → `foreground` / `card-foreground`
   - 强调色 → `ring` / `chart-1`
3. 壁纸/背景图 → base64 后直接写进 `modes.*.extra.chat-bg-image`，格式为 `url("data:image/...;base64,...")`（`assets` 仅作素材登记，当前版本不参与渲染，无需重复填同一份图）。
4. 字体文件 → base64 放进 `typography.fontFaces`（`src` 为 data URL），`family` 写进 `typography.sans`。
5. 气泡透明度、思考链颜色 → 写进 `modes.*.extra`。
6. 补上 `meta`（id/name）与 `format: "orangechat-themepack"`、`version: 1`。

字段都是可选的，转换时有多少写多少即可。等拿到真实 `.red` 文件，我可以直接写转换器自动完成映射。

## 包格式速查

```jsonc
{
  "format": "orangechat-themepack",
  "version": 1,
  "meta": { "id": "唯一id", "name": "名称", "description": "", "author": "" },
  "typography": {
    "sans": "字体栈", "serif": "...", "mono": "...",
    "fontFaces": [ { "family": "...", "src": "data:font/...;base64,...", "weight": "400", "style": "normal" } ]
  },
  "modes": {
    "light": {
      "tokens": { "primary": "oklch(...)", "background": "#fff", "...": "..." },
      "extra":  { "bubble-user-opacity": "0.85", "thinking-bg": "...", "chat-bg-image": "url(...)", "...": "..." }
    },
    "dark": { "tokens": {}, "extra": {} }
  },
  "display": { "fontSizeRatio": 1, "showThinkingContent": true, "...": "..." },
  "assets": { "名字": "data:image/png;base64,..." }
}
```

颜色必须为**安全的 CSS 颜色语法**（`#hex`、`rgb()`、`hsl()`、`oklch()`、`oklab()`、`color-mix()`、`var()`、命名色），含 `;` `{}` `@` 等逃逸字符的值会被拒绝。`tokens` 用标准 shadcn 变量名；`extra` 用扩展变量名，按语义校验：`*-opacity` 为 0..1 数值、`*-blur`/`*-radius` 为非负长度、`chat-bg-image` 为 `url(data:image/…|https://…)`、其余按颜色。完整白名单见 `schema.ts`。
