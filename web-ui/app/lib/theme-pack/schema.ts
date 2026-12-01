/**
 * ThemePack（橘瓣美化包）格式定义
 *
 * 安全设计：美化包是可分享的外部文件，内容完全不可信。本 schema 在边界做
 * 白名单校验，且**按字段语义分流**——不能用一套通用 CSS 值规则处理所有字段，
 * 否则会误杀 data URL（含 `;base64,`）这类合法值。
 */
import { z } from "zod";

const MAX_VALUE_LEN = 4096;
const MAX_DATA_URL_LEN = 2 * 1024 * 1024;
const MAX_RECORD_ENTRIES = 128;
const MAX_FONT_FACES = 16;

/** CSS 颜色：白名单语法，禁止声明/规则逃逸字符 */
const SAFE_COLOR_RE =
  /^#[0-9a-fA-F]{3,8}$|^rgba?\([^;{}@<>\\]*\)$|^hsla?\([^;{}@<>\\]*\)$|^oklch\([^;{}@<>\\]*\)$|^oklab\([^;{}@<>\\]*\)$|^color-mix\([^;{}@<>\\]*\)$|^var\(--[a-zA-Z][\w-]*\)$|^transparent$|^currentColor$|^[a-zA-Z]+$/;

/** 无单位数值（透明度）：0..1 */
const OPACITY_RE = /^(1|0|0?\.\d+)$/;
/** 长度值（圆角/模糊）：非负，可带 px/rem/em 单位 */
const LENGTH_RE = /^(0|[1-9]\d*)(\.\d+)?(px|rem|em)?$/;

export const cssColor = z
  .string()
  .min(1)
  .max(MAX_VALUE_LEN)
  .refine((v) => SAFE_COLOR_RE.test(v.trim()), {
    message: "必须是安全的 CSS 颜色值（#hex / rgb() / oklch() / color-mix() / var()）",
  });

/** data URL：仅 image/font 的 base64，分号是语法的一部分，必须允许。
 * 纵深防御：排除 svg+xml——虽然 image context 下 SVG 脚本是惰性的，但美化包场景不需要它 */
function isDataUrl(v: string, kind: "image" | "font"): boolean {
  return new RegExp(
    `^data:${kind}/(?!svg\\+xml;)[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$`,
  ).test(v);
}

/**
 * https URL：禁止内网/loopback/裸 IP，防内网探测与追踪。
 * 同时禁止 CSS 危险字符（`;{}<>"'\\`），因为值会被拼进 url("...")。
 */
function isSafeHttpsUrl(v: string): boolean {
  if (!/^https:\/\//i.test(v)) return false;
  if (/[;{}<>"'\\\s]/.test(v)) return false;
  try {
    const url = new URL(v);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "localhost" || host.endsWith(".localhost")) return false;
    if (host === "0.0.0.0" || host === "::1" || host === "[::1]") return false;
    // 拒绝IPv4/IPv6字面量（含私网、loopback、link-local）
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false;
    if (/^[0-9a-fA-F:]+$/.test(host) && host.includes(":")) return false;
    return true;
  } catch {
    return false;
  }
}

/** 资源 URL：data:(image|font) 或安全的 https */
export const safeAssetUrl = z
  .string()
  .min(1)
  .max(MAX_DATA_URL_LEN)
  .refine((v) => isDataUrl(v, "image") || isDataUrl(v, "font") || isSafeHttpsUrl(v), {
    message: "仅允许 data:image/font 或公网 https 资源（禁止内网地址）",
  });

/** 字体栈：放行中文/日文/韩文字体名，仍禁止声明逃逸字符 */
const SAFE_FONT_STACK_RE =
  /^[a-zA-Z0-9\s,_\-"'"'"'\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+$/;

export const fontStack = z
  .string()
  .min(1)
  .max(MAX_VALUE_LEN)
  .refine((v) => SAFE_FONT_STACK_RE.test(v), { message: "字体栈含非法字符" });

/** 颜色 token：变量名 -> 安全颜色值 */
const colorRecord = z
  .record(z.string().regex(/^[a-zA-Z][\w-]*$/, "变量名非法"), cssColor)
  .refine((r) => Object.keys(r).length <= MAX_RECORD_ENTRIES, {
    message: `最多 ${MAX_RECORD_ENTRIES} 个颜色 token`,
  });

/**
 * 扩展 token：按 key 语义分流校验。
 * chat-bg-image 是 url(...) 包裹的资源，上限放宽到 data URL 大小；
 * opacity 仅无单位数值、blur/radius 仅长度值；其余按颜色。
 */
const extraRecord = z
  .record(z.string().regex(/^[a-zA-Z][\w-]*$/, "变量名非法"), z.string())
  .refine((r) => Object.keys(r).length <= MAX_RECORD_ENTRIES, {
    message: `最多 ${MAX_RECORD_ENTRIES} 个扩展 token`,
  })
  .superRefine((r, ctx) => {
    for (const [name, value] of Object.entries(r)) {
      if (name === "chat-bg-image") {
        if (value.length > MAX_DATA_URL_LEN) {
          ctx.addIssue({ code: "custom", path: [name], message: "背景图过大" });
          continue;
        }
        const m = /^url\(["']?([^"')]+)["']?\)$/.exec(value.trim());
        const inner = m?.[1] ?? "";
        if (!m || !(isDataUrl(inner, "image") || isSafeHttpsUrl(inner))) {
          ctx.addIssue({
            code: "custom",
            path: [name],
            message: "chat-bg-image 必须是 url(data:image/...|https://...)",
          });
        }
      } else if (/opacity$/i.test(name)) {
        if (value.length > 64 || !OPACITY_RE.test(value.trim())) {
          ctx.addIssue({ code: "custom", path: [name], message: `${name} 必须是 0..1 的数值` });
        }
      } else if (/blur$|radius$/i.test(name)) {
        if (value.length > 64 || !LENGTH_RE.test(value.trim())) {
          ctx.addIssue({ code: "custom", path: [name], message: `${name} 必须是非负长度值` });
        }
      } else {
        if (!SAFE_COLOR_RE.test(value.trim())) {
          ctx.addIssue({ code: "custom", path: [name], message: `${name} 必须是安全的 CSS 颜色值` });
        }
      }
    }
  });

const modeColorsSchema = z.object({
  tokens: colorRecord.default({}),
  extra: extraRecord.default({}),
});

const fontFaceSchema = z.object({
  family: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z][a-zA-Z0-9 _-]*$/, "字体名含非法字符"),
  src: safeAssetUrl,
  weight: z
    .string()
    .max(32)
    .regex(/^(100|200|300|400|500|600|700|800|900|normal|bold|[1-9]00\s+[1-9]00)$/, "weight 非法")
    .default("400"),
  style: z.enum(["normal", "italic", "oblique"]).default("normal"),
});

const typographySchema = z.object({
  sans: fontStack.optional(),
  serif: fontStack.optional(),
  mono: fontStack.optional(),
  fontFaces: z.array(fontFaceSchema).max(MAX_FONT_FACES).default([]),
});

const displaySchema = z.object({
  fontSizeRatio: z.number().min(0.5).max(3).optional(),
  showThinkingContent: z.boolean().optional(),
  autoCloseThinking: z.boolean().optional(),
  showUserAvatar: z.boolean().optional(),
  showModelName: z.boolean().optional(),
});

const assetsSchema = z
  .record(z.string().regex(/^[a-zA-Z][\w-]*$/, "素材名非法"), safeAssetUrl)
  .refine((r) => Object.keys(r).length <= MAX_RECORD_ENTRIES, {
    message: `最多 ${MAX_RECORD_ENTRIES} 个素材`,
  });

const safeId = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, "id 仅允许字母、数字、下划线、连字符");

export const themePackSchema = z.object({
  format: z.literal("orangechat-themepack"),
  version: z.number().int().positive().max(1000).default(1),
  meta: z.object({
    id: safeId,
    name: z.string().min(1).max(128),
    description: z.string().max(1024).default(""),
    author: z.string().max(128).default(""),
    thumbnail: safeAssetUrl.optional(),
  }),
  typography: typographySchema.default({ fontFaces: [] }),
  modes: z.object({
    light: modeColorsSchema.default({ tokens: {}, extra: {} }),
    dark: modeColorsSchema.default({ tokens: {}, extra: {} }),
  }),
  display: displaySchema.optional(),
  assets: assetsSchema.default({}),
});

export type ThemePack = z.infer<typeof themePackSchema>;
export type FontFace = z.infer<typeof fontFaceSchema>;
export type ModeColors = z.infer<typeof modeColorsSchema>;

export type ParseResult =
  | { ok: true; pack: ThemePack }
  | { ok: false; errors: string[] };

export function parseThemePack(json: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, errors: ["不是合法的 JSON 文件"] };
  }
  const result = themePackSchema.safeParse(raw);
  if (result.success) return { ok: true, pack: result.data };
  const errors = result.error.issues.map((i) => {
    const path = i.path.join(".");
    return path ? `${path}: ${i.message}` : i.message;
  });
  return { ok: false, errors };
}

export function createEmptyPack(): ThemePack {
  return {
    format: "orangechat-themepack",
    version: 1,
    meta: { id: "", name: "", description: "", author: "" },
    typography: { fontFaces: [] },
    modes: {
      light: { tokens: {}, extra: {} },
      dark: { tokens: {}, extra: {} },
    },
    assets: {},
  };
}
