/**
 * ThemePack 存储与导入
 *
 * 包的持久化分两块：
 *   1. 包本身（JSON）存 localStorage，供「我的美化包」列表使用。
 *   2. 当前生效的样式通过 compileThemePack -> setCustomThemeCss 走主题通道。
 *   3. display 类设置（字号比例等）走后端 API POST /api/settings/display。
 *
 * 健壮性：所有 localStorage 写入都捕获配额异常；读回时用 schema 逐条校验，
 * 避免坏数据导致 UI 崩溃或静默覆盖。
 */
import api from "~/services/api";
import type { CustomThemeCss } from "~/components/theme-provider";
import { compileThemePack } from "./compiler";
import { parseThemePack, themePackSchema, type ThemePack } from "./schema";

const PACK_LIST_KEY = "orangechat:theme-packs";
const ACTIVE_PACK_KEY = "orangechat:theme-pack-active";

export type StoredPack = {
  pack: ThemePack;
  importedAt: number;
};

export type WriteResult = { ok: true } | { ok: false; error: string };

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

/** 读取所有已保存的包（逐条用 schema 校验，跳过损坏条目，不丢原始数据） */
export function listPacks(): StoredPack[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(PACK_LIST_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: StoredPack[] = [];
    for (const item of parsed) {
      const candidate = item as Partial<StoredPack> | null;
      if (!candidate || typeof candidate !== "object") continue;
      const result = themePackSchema.safeParse(candidate.pack);
      if (!result.success) continue;
      valid.push({
        pack: result.data,
        importedAt: typeof candidate.importedAt === "number" ? candidate.importedAt : Date.now(),
      });
    }
    return valid;
  } catch {
    return [];
  }
}

/** 带配额异常处理的持久化 */
function persistPacks(packs: StoredPack[]): WriteResult {
  if (!isBrowser()) return { ok: true };
  try {
    window.localStorage.setItem(PACK_LIST_KEY, JSON.stringify(packs));
    return { ok: true };
  } catch (error) {
    const message =
      error instanceof DOMException && error.name === "QuotaExceededError"
        ? "存储空间已满，请先删除其他美化包"
        : error instanceof Error
          ? error.message
          : String(error);
    return { ok: false, error: message };
  }
}

/** 只解析出包的 meta.id（用于导入前的覆盖确认），与正式校验保持一致 */
export function parsePackMetaId(json: string): string | null {
  try {
    const raw: unknown = JSON.parse(json);
    const result = themePackSchema.safeParse(raw);
    return result.success ? result.data.meta.id : null;
  } catch {
    return null;
  }
}

export type ImportResult =
  | { ok: true; pack: ThemePack; replaced: boolean }
  | { ok: false; errors: string[] };

/** 校验并导入一个包（JSON 字符串） */
export function importPack(json: string): ImportResult {
  const result = parseThemePack(json);
  if (!result.ok) return result;

  const packs = listPacks();
  const replaced = packs.some((p) => p.pack.meta.id === result.pack.meta.id);
  const next = packs.filter((p) => p.pack.meta.id !== result.pack.meta.id);
  next.push({
    pack: result.pack,
    importedAt: Date.now(),
  });
  const write = persistPacks(next);
  if (!write.ok) return { ok: false, errors: [write.error] };
  return { ok: true, pack: result.pack, replaced };
}

/** 删除一个包；返回是否删的是活动包及写入结果 */
export function deletePack(id: string): WriteResult & { wasActive: boolean } {
  const wasActive = isBrowser() && window.localStorage.getItem(ACTIVE_PACK_KEY) === id;
  const write = persistPacks(listPacks().filter((p) => p.pack.meta.id !== id));
  if (write.ok && wasActive && isBrowser()) {
    window.localStorage.removeItem(ACTIVE_PACK_KEY);
  }
  return { ...write, wasActive };
}

export function getActivePackId(): string | null {
  if (!isBrowser()) return null;
  return window.localStorage.getItem(ACTIVE_PACK_KEY);
}

export function setActivePackId(id: string): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(ACTIVE_PACK_KEY, id);
  } catch {
    // 活动 id 很小，理论上不会超限；忽略即可
  }
}

export type ApplyResult = {
  cssApplied: boolean;
  displayApplied: boolean;
  displayError?: string;
  /** 包是否只有空样式（无任何可注入内容） */
  empty: boolean;
};

/**
 * 应用一个包：注入 CSS + 写入后端 display 设置。
 * 注意：主题切换（setColorTheme("custom")）由 UI 层无条件执行，不依赖本函数结果，
 * 避免 display 请求失败时 CSS 注入了却不生效。
 */
export async function applyPack(
  pack: ThemePack,
  applyCss: (css: CustomThemeCss) => void,
): Promise<ApplyResult> {
  const compiled = compileThemePack(pack);
  const empty = !compiled.light.trim() && !compiled.dark.trim();
  // 空包也要注入空 CSS，清空之前应用过的包样式，避免"显示使用中却是旧外观"
  applyCss(empty ? { light: "", dark: "" } : compiled);
  setActivePackId(pack.meta.id);

  let displayApplied = false;
  let displayError: string | undefined;
  if (pack.display && Object.keys(pack.display).length > 0) {
    try {
      await api.post("settings/display", pack.display);
      displayApplied = true;
    } catch {
      // 不回显后端原始异常（可能含内部路径/类名），用本地化文案代替
      displayError = "localized";
    }
  }

  return { cssApplied: !empty, displayApplied, displayError, empty };
}

/** 把包序列化为美观的 JSON 文本，供导出/分享。 */
export function serializePack(pack: ThemePack): string {
  return JSON.stringify(pack, null, 2);
}
