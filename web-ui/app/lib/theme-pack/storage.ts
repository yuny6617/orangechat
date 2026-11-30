/**
 * ThemePack 存储与导入
 *
 * 包的持久化分两块：
 *   1. 包本身（JSON）存 localStorage，供「我的美化包」列表使用。
 *   2. 当前生效的样式通过 compileThemePack -> setCustomThemeCss 走主题通道。
 *   3. display 类设置（字号比例等）走后端 API POST /api/settings/display。
 *
 * 图片素材以 data URL 存在包里，导入时按需映射到 CSS 变量（见 compiler）。
 */
import api from "~/services/api";
import type { CustomThemeCss } from "~/components/theme-provider";
import { compileThemePack } from "./compiler";
import { parseThemePack, type ThemePack } from "./schema";

const PACK_LIST_KEY = "orangechat:theme-packs";
const ACTIVE_PACK_KEY = "orangechat:theme-pack-active";

export type StoredPack = {
  pack: ThemePack;
  /** 编译后的 CSS，缓存避免每次重算 */
  compiled: CustomThemeCss;
  importedAt: number;
};

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

/** 读取所有已保存的包 */
export function listPacks(): StoredPack[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(PACK_LIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredPack[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistPacks(packs: StoredPack[]): void {
  if (!isBrowser()) return;
  window.localStorage.setItem(PACK_LIST_KEY, JSON.stringify(packs));
}

/** 校验并导入一个包（JSON 字符串） */
export function importPack(json: string): { ok: true; pack: ThemePack } | { ok: false; errors: string[] } {
  const result = parseThemePack(json);
  if (!result.ok) return result;

  const packs = listPacks().filter((p) => p.pack.meta.id !== result.pack.meta.id);
  packs.push({
    pack: result.pack,
    compiled: compileThemePack(result.pack),
    importedAt: Date.now(),
  });
  persistPacks(packs);
  return { ok: true, pack: result.pack };
}

/** 删除一个包 */
export function deletePack(id: string): void {
  persistPacks(listPacks().filter((p) => p.pack.meta.id !== id));
  if (isBrowser() && window.localStorage.getItem(ACTIVE_PACK_KEY) === id) {
    window.localStorage.removeItem(ACTIVE_PACK_KEY);
  }
}

export function getActivePackId(): string | null {
  if (!isBrowser()) return null;
  return window.localStorage.getItem(ACTIVE_PACK_KEY);
}

export function setActivePackId(id: string): void {
  if (!isBrowser()) return;
  window.localStorage.setItem(ACTIVE_PACK_KEY, id);
}

/**
 * 应用一个包：注入 CSS + 写入后端 display 设置。
 * @param applyCss 由 UI 层传入的 setCustomThemeCss 回调
 */
export async function applyPack(
  pack: ThemePack,
  applyCss: (css: CustomThemeCss) => void,
): Promise<{ cssApplied: boolean; displayApplied: boolean; displayError?: string }> {
  const compiled = compileThemePack(pack);
  applyCss(compiled);
  setActivePackId(pack.meta.id);

  let displayApplied = false;
  let displayError: string | undefined;
  if (pack.display && Object.keys(pack.display).length > 0) {
    try {
      await api.post("settings/display", pack.display);
      displayApplied = true;
    } catch (error) {
      displayError = error instanceof Error ? error.message : String(error);
    }
  }

  return { cssApplied: true, displayApplied, displayError };
}

/**
 * 把包序列化为美观的 JSON 文本，供导出/分享。
 */
export function serializePack(pack: ThemePack): string {
  return JSON.stringify(pack, null, 2);
}
