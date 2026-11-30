/**
 * ThemePack 编译器
 * 把 ThemePack 编译成两段 CSS（light / dark），交给 theme-provider 的
 * setCustomThemeCss 注入。这样美化包完全复用前端已有的「自定义主题」通道，
 * 不需要改动任何业务组件。
 *
 * 覆盖范围：
 *   - 标准颜色 token  ->  --background / --primary / ... （Tailwind v4 @theme 已映射）
 *   - 扩展 token       ->  --bubble-* / --thinking-* / --chat-bg-* （需组件侧消费，见 chat.css）
 *   - 字体栈           ->  --font-sans / --font-serif / --font-mono
 *   - 自定义字体       ->  @font-face
 *   - 圆角             ->  --radius
 */
import type { ModeColors, ThemePack } from "./schema";

/** 把变量名 -> 值的记录编译成 CSS 声明块 */
function declarations(record: Record<string, string>): string {
  const lines: string[] = [];
  for (const [name, value] of Object.entries(record)) {
    if (!name || !value) continue;
    // 只接受安全的变量名，防注入
    if (!/^[a-zA-Z][\w-]*$/.test(name)) continue;
    // -- 开头的视为已经是完整变量名，否则补 --
    const varName = name.startsWith("--") ? name : `--${name}`;
    lines.push(`  ${varName}: ${value.trim().replace(/;\s*$/, "")};`);
  }
  return lines.join("\n");
}

/** 编译单个模式的颜色块 */
function compileMode(colors: ModeColors, isDark: boolean): string {
  const selector = isDark ? ":root.dark[data-theme=\"custom\"]" : ":root[data-theme=\"custom\"]";
  const body = [
    declarations(colors.tokens),
    declarations(colors.extra),
  ]
    .filter(Boolean)
    .join("\n");
  if (!body) return "";
  return `${selector} {\n${body}\n}`;
}

/** 编译字体栈（放在两个模式都生效的根作用域） */
function compileFontStacks(pack: ThemePack): string {
  const { sans, serif, mono } = pack.typography;
  const body = declarations({
    ...(sans ? { "font-sans": sans } : {}),
    ...(serif ? { "font-serif": serif } : {}),
    ...(mono ? { "font-mono": mono } : {}),
  });
  if (!body) return "";
  return `:root[data-theme="custom"] {\n${body}\n}`;
}

/** 编译 @font-face —— 复用已注入的 data URL */
function compileFontFaces(pack: ThemePack): string {
  return pack.typography.fontFaces
    .map((f) => {
      const src = /^data:|^https?:\/\//.test(f.src) ? `url("${f.src}")` : f.src;
      return `@font-face {\n  font-family: "${f.family}";\n  src: ${src};\n  font-weight: ${f.weight};\n  font-style: ${f.style};\n  font-display: swap;\n}`;
    })
    .join("\n\n");
}

export type CompiledTheme = {
  /** 交给 setCustomThemeCss.light */
  light: string;
  /** 交给 setCustomThemeCss.dark */
  dark: string;
};

/**
 * 把美化包编译成可直接注入的 CSS。
 * 字体栈和 @font-face 需要明暗都生效，因此同时写入 light 与 dark。
 */
export function compileThemePack(pack: ThemePack): CompiledTheme {
  const fontFaces = compileFontFaces(pack);
  const fontStacks = compileFontStacks(pack);

  const shared = [fontFaces, fontStacks].filter(Boolean).join("\n\n");

  const light = [compileMode(pack.modes.light, false), shared].filter(Boolean).join("\n\n");
  const dark = [compileMode(pack.modes.dark, true), shared].filter(Boolean).join("\n\n");

  return { light, dark };
}

/**
 * 把当前生效的 CSS 反向提取为美化包（用于「导出当前主题」）。
 * 仅提取颜色 token，因为组件不会回写扩展 token 的运行时值。
 */
export function extractTokensFromCss(css: string, mode: "light" | "dark"): ModeColors {
  const tokens: Record<string, string> = {};
  const extra: Record<string, string> = {};
  const re = /(--[\w-]+)\s*:\s*([^;]+);/g;
  let match: RegExpExecArray | null;
  const extraSet = new Set([
    "bubble-user-bg", "bubble-user-fg", "bubble-assistant-bg", "bubble-assistant-fg",
    "bubble-opacity", "bubble-radius", "thinking-bg", "thinking-fg", "thinking-border",
    "chat-bg-color", "chat-bg-image", "chat-bg-opacity", "chat-bg-blur",
  ]);
  while ((match = re.exec(css)) !== null) {
    const name = match[1].replace(/^--/, "");
    const value = match[2].trim();
    if (extraSet.has(name)) extra[name] = value;
    else tokens[name] = value;
  }
  return { tokens, extra };
}
