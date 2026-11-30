/**
 * ThemePack（橘瓣美化包）格式定义
 *
 * 一个美化包把所有外观自定义项打包成一个文件，导入后一次性打通：
 *   - 配色 token（背景/前景/主色/气泡/思考链…），含 light / dark 双模式
 *   - 字体（sans / serif / mono / 自定义 @font-face）
 *   - 气泡透明度、圆角、阴影
 *   - 思考链（Chain of Thought）样式
 *   - 聊天背景（纯色 / 渐变 / 图片 + 模糊 + 透明度）
 *   - 插图素材（空状态插画、头像框等，data URL）
 *
 * 设计原则：
 *   1. 全部字段可选，包只声明想覆盖的项，未声明的保留前端默认值。
 *   2. 颜色统一用 CSS 颜色语法（#hex / rgb() / oklch()），直接写进 CSS 变量。
 *   3. 素材用 data URL，随包携带，不依赖外部网络。
 *   4. 有 version 字段，便于后续平滑升级。
 */
import { z } from "zod";

/** 颜色 token：shadcn/Tailwind v4 的标准变量名（不含 -- 前缀） */
export const COLOR_TOKEN_NAMES = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "destructive-foreground",
  "border",
  "input",
  "ring",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "sidebar",
  "sidebar-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "sidebar-ring",
] as const;

export type ColorTokenName = (typeof COLOR_TOKEN_NAMES)[number];

/** 橘瓣专属的扩展 token（气泡 / 思考链 / 背景） */
export const EXTRA_TOKEN_NAMES = [
  "bubble-user-bg",
  "bubble-user-fg",
  "bubble-assistant-bg",
  "bubble-assistant-fg",
  "bubble-opacity",
  "bubble-radius",
  "thinking-bg",
  "thinking-fg",
  "thinking-border",
  "chat-bg-color",
  "chat-bg-image",
  "chat-bg-opacity",
  "chat-bg-blur",
] as const;

export type ExtraTokenName = (typeof EXTRA_TOKEN_NAMES)[number];

const colorRecord = z.record(z.string(), z.string());

const modeColorsSchema = z.object({
  /** 标准颜色 token，如 { "primary": "oklch(0.62 0.18 348)", "background": "#faf5ff" } */
  tokens: colorRecord.default({}),
  /** 橘瓣扩展 token（气泡 / 思考链 / 背景等），同样写变量名 -> CSS 值 */
  extra: colorRecord.default({}),
});

const fontFaceSchema = z.object({
  /** @font-face 的 font-family 名称 */
  family: z.string().min(1),
  /** 字体文件 data URL（woff2/woff/ttf/otf），或普通 URL */
  src: z.string().min(1),
  weight: z.string().default("400"),
  style: z.string().default("normal"),
});

const typographySchema = z.object({
  /** 对应 --font-sans / --font-serif / --font-mono，写完整 font-family 栈 */
  sans: z.string().optional(),
  serif: z.string().optional(),
  mono: z.string().optional(),
  /** 需要注入的自定义字体（生成 @font-face） */
  fontFaces: z.array(fontFaceSchema).default([]),
});

/** 字号缩放比例，属于后端 displaySetting，需要 API 写入 */
const displaySchema = z.object({
  fontSizeRatio: z.number().min(0.5).max(3).optional(),
  showThinkingContent: z.boolean().optional(),
  autoCloseThinking: z.boolean().optional(),
  showUserAvatar: z.boolean().optional(),
  showModelName: z.boolean().optional(),
});

/** 插图素材：name -> data URL（image/*） */
const assetsSchema = z.record(z.string(), z.string());

export const themePackSchema = z.object({
  /** 固定标识，用于识别文件类型 */
  format: z.literal("orangechat-themepack"),
  /** 包格式版本 */
  version: z.number().int().positive().default(1),
  meta: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().default(""),
    author: z.string().default(""),
    /** 预览图 data URL（可选） */
    thumbnail: z.string().optional(),
  }),
  /** 字体 */
  typography: typographySchema.default({ fontFaces: [] }),
  /** 配色：可只提供 light、只提供 dark，或两者都提供 */
  modes: z.object({
    light: modeColorsSchema.default({ tokens: {}, extra: {} }),
    dark: modeColorsSchema.default({ tokens: {}, extra: {} }),
  }),
  /** 后端 displaySetting 覆盖项（可选，导入时走 API） */
  display: displaySchema.optional(),
  /** 插图素材（data URL） */
  assets: assetsSchema.default({}),
});

export type ThemePack = z.infer<typeof themePackSchema>;
export type FontFace = z.infer<typeof fontFaceSchema>;
export type ModeColors = z.infer<typeof modeColorsSchema>;

/** 校验失败时的结构化结果 */
export type ParseResult =
  | { ok: true; pack: ThemePack }
  | { ok: false; errors: string[] };

/** 解析 JSON 字符串并校验 */
export function parseThemePack(json: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, errors: ["不是合法的 JSON 文件"] };
  }
  const result = themePackSchema.safeParse(raw);
  if (result.success) {
    return { ok: true, pack: result.data };
  }
  const errors = result.error.issues.map((i) => {
    const path = i.path.join(".");
    return path ? `${path}: ${i.message}` : i.message;
  });
  return { ok: false, errors };
}

/** 生成一个空白包模板 */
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
