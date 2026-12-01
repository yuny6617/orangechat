/**
 * ThemePack 编译器
 * 把 ThemePack 编译成两段 CSS（light / dark），交给 theme-provider 的
 * setCustomThemeCss 注入，完全复用前端已有的「自定义主题」通道。
 *
 * 安全：输入已过 schema.ts 白名单校验；这里按字段语义做二次防御，
 * 关键是不能一刀切拒绝分号——data URL 的 `;base64,` 是合法语法。
 */
import type { ModeColors, ThemePack } from "./schema";

/** 通用 CSS 值防御：拒绝声明/规则逃逸字符（用于颜色、数值、字体栈） */
function sanitizeCssValue(value: string): string {
  // \u2028/\u2029/\f 是 JS 行终止符但 CSS 里也可能被当作空白，统一拒绝，与 schema 口径一致
  if (/[;{}<>@\\\n\r\u2028\u2029\f]/.test(value)) return "";
  return value.trim();
}

/** URL 值防御：允许 data: 的分号，只剥离能逃逸 url() 的引号/反斜杠/空白 */
function sanitizeUrl(value: string): string {
  if (/[\n\r\u2028\u2029\f{}<>]/.test(value)) return "";
  if (!/^data:[a-zA-Z0-9.+-]+\/(?!svg\+xml;)[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$|^https:\/\/[^\s"'\\<>;{}]+$/.test(value)) {
    return "";
  }
  return value;
}

/** 把变量名 -> 值的记录编译成 CSS 声明块 */
function declarations(record: Record<string, string>): string {
  const lines: string[] = [];
  for (const [name, rawValue] of Object.entries(record)) {
    if (!name || !rawValue) continue;
    if (!/^[a-zA-Z][\w-]*$/.test(name) || name.startsWith("--")) continue;

    let value: string;
    if (name === "chat-bg-image") {
      // 形如 url("data:image/png;base64,...") 或 url("https://...")
      const m = /^url\(["']?([^"')]+)["']?\)$/.exec(rawValue.trim());
      if (!m) continue;
      const safe = sanitizeUrl(m[1]);
      if (!safe) continue;
      value = `url("${safe}")`;
    } else {
      value = sanitizeCssValue(rawValue);
    }
    if (!value) continue;
    lines.push(`  --${name}: ${value};`);
  }
  return lines.join("\n");
}

function compileMode(colors: ModeColors, isDark: boolean): string {
  const selector = isDark ? ':root.dark[data-theme="custom"]' : ':root[data-theme="custom"]';
  const body = [declarations(colors.tokens), declarations(colors.extra)]
    .filter(Boolean)
    .join("\n");
  if (!body) return "";
  return `${selector} {\n${body}\n}`;
}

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

/** @font-face：family/weight/style 已被 schema 限制；src 保留 ;base64 分隔符 */
function compileFontFaces(pack: ThemePack): string {
  return pack.typography.fontFaces
    .map((f) => {
      const family = f.family.replace(/["'\\;{}<>]/g, "");
      const src = sanitizeUrl(f.src);
      if (!src) return "";
      return (
        `@font-face {\n` +
        `  font-family: "${family}";\n` +
        `  src: url("${src}");\n` +
        `  font-weight: ${f.weight};\n` +
        `  font-style: ${f.style};\n` +
        `  font-display: swap;\n` +
        `}`
      );
    })
    .filter(Boolean)
    .join("\n\n");
}

export type CompiledTheme = { light: string; dark: string };

export function compileThemePack(pack: ThemePack): CompiledTheme {
  const fontFaces = compileFontFaces(pack);
  const fontStacks = compileFontStacks(pack);
  const shared = [fontFaces, fontStacks].filter(Boolean).join("\n\n");

  // @font-face 若出现在选择器块内是非法 CSS：当包只有字体（无 token 块）时，
  // scopeCustomThemeCss 的兜底会把整个输出包进 :root{...} 导致字体失效。
  // 这里补一个空的 custom 作用域块作为"锚"，让 scope 逻辑原样放行。
  const ensureScopeAnchor = (css: string, isDark: boolean): string => {
    if (!css || /:root(\.dark)?\[data-theme="custom"\]\s*\{/.test(css)) return css;
    const selector = isDark ? ':root.dark[data-theme="custom"]' : ':root[data-theme="custom"]';
    return `${selector} {}\n\n${css}`;
  };

  const light = ensureScopeAnchor(
    [compileMode(pack.modes.light, false), shared].filter(Boolean).join("\n\n"),
    false,
  );
  const dark = ensureScopeAnchor(
    [compileMode(pack.modes.dark, true), shared].filter(Boolean).join("\n\n"),
    true,
  );

  return { light, dark };
}
