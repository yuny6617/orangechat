/**
 * 美化包管理对话框
 * 导入 / 应用 / 删除 ThemePack。导入后一次性打通配色、字体、气泡、
 * 思考链、聊天背景、插图与透明度，无需逐项手动设置。
 */
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  Check,
  Download,
  FileJson,
  Palette,
  Trash2,
  Upload,
} from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { ScrollArea } from "~/components/ui/scroll-area";
import type { CustomThemeCss } from "~/components/theme-provider";
import {
  applyPack,
  deletePack,
  importPack,
  listPacks,
  serializePack,
  getActivePackId,
  type StoredPack,
} from "~/lib/theme-pack/storage";

type ThemePackDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 由 sidebar 传入，复用 theme-provider 的 setCustomThemeCss */
  onApplyCss: (css: CustomThemeCss) => void;
  /** 应用成功后切到 custom 配色 */
  onApplied: () => void;
};

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ThemePackDialog({
  open,
  onOpenChange,
  onApplyCss,
  onApplied,
}: ThemePackDialogProps) {
  const { t } = useTranslation();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [packs, setPacks] = React.useState<StoredPack[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setPacks(listPacks());
    setActiveId(getActivePackId());
  }, [open]);

  const refresh = React.useCallback(() => {
    setPacks(listPacks());
    setActiveId(getActivePackId());
  }, []);

  const handleFile = React.useCallback(
    async (file: File) => {
      setBusy(true);
      try {
        const text = await file.text();
        const result = importPack(text);
        if (!result.ok) {
          toast.error(t("theme_pack.import_failed"), {
            description: result.errors.slice(0, 3).join("；"),
          });
          return;
        }
        refresh();
        toast.success(t("theme_pack.import_success"), {
          description: result.pack.meta.name,
        });
      } finally {
        setBusy(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [refresh, t],
  );

  const handleApply = React.useCallback(
    async (item: StoredPack) => {
      setBusy(true);
      try {
        const result = await applyPack(item.pack, onApplyCss);
        if (result.displayError) {
          toast.warning(t("theme_pack.display_partial"), {
            description: result.displayError,
          });
        } else {
          onApplied();
          toast.success(t("theme_pack.apply_success"), {
            description: item.pack.meta.name,
          });
        }
        setActiveId(getActivePackId());
      } finally {
        setBusy(false);
      }
    },
    [onApplyCss, onApplied, t],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85svh] max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Palette className="size-5" />
            {t("theme_pack.title")}
          </DialogTitle>
          <DialogDescription>{t("theme_pack.description")}</DialogDescription>
        </DialogHeader>

        <input
          ref={inputRef}
          type="file"
          accept=".json,.themepack,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="w-full"
        >
          <Upload className="size-4" />
          {t("theme_pack.import_file")}
        </Button>

        <ScrollArea className="max-h-[50svh] pr-2">
          <div className="space-y-2">
            {packs.length === 0 && (
              <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
                <FileJson className="size-8 opacity-60" />
                <span className="text-sm">{t("theme_pack.empty")}</span>
              </div>
            )}
            {packs.map((item) => {
              const active = item.pack.meta.id === activeId;
              return (
                <div
                  key={item.pack.meta.id}
                  className="flex items-center gap-3 rounded-lg border bg-card p-3"
                >
                  {item.pack.meta.thumbnail ? (
                    <img
                      src={item.pack.meta.thumbnail}
                      alt=""
                      className="size-12 rounded-md object-cover"
                    />
                  ) : (
                    <div className="flex size-12 items-center justify-center rounded-md bg-muted">
                      <Palette className="size-5 text-muted-foreground" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">
                        {item.pack.meta.name}
                      </span>
                      {active && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary">
                          <Check className="size-3" />
                          {t("theme_pack.active")}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {item.pack.meta.description || item.pack.meta.author || `v${item.pack.version}`}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    title={t("theme_pack.export")}
                    onClick={() =>
                      download(
                        `${item.pack.meta.id || "theme"}.themepack.json`,
                        serializePack(item.pack),
                      )
                    }
                  >
                    <Download className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={active ? "secondary" : "default"}
                    disabled={busy}
                    onClick={() => void handleApply(item)}
                  >
                    {t("theme_pack.apply")}
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    title={t("theme_pack.delete")}
                    onClick={() => {
                      deletePack(item.pack.meta.id);
                      refresh();
                      toast.success(t("theme_pack.deleted"));
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              );
            })}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
