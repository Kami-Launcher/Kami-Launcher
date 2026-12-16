import { Activity, BookOpen, Gamepad2, Globe2, Languages, Palette, ShieldCheck, Video, Zap } from "lucide-react";
import type { ComponentType } from "react";
import { getArticleById, type ArticleId } from "../data/gameLauncherBlog";
import type { PaletteConfig } from "../data/gameLauncherData";

interface ArticleCoverProps {
  articleId: ArticleId;
  size?: "card" | "hero";
  palette?: PaletteConfig;
  className?: string;
}

const ICONS: Record<ArticleId, ComponentType<{ className?: string }>> = {
  "getting-started": BookOpen,
  "unified-library": Gamepad2,
  "epic-rockstar-recomp": Globe2,
  "instant-replay": Video,
  "smart-auto-clips": Zap,
  "game-boost": Activity,
  "themes-and-language": Palette,
  "save-manager": ShieldCheck,
  "sync-and-mobile": Activity,
  "updates-and-troubleshooting": Languages,
};

export function ArticleCover({ articleId, size = "card", palette, className = "" }: ArticleCoverProps) {
  const article = getArticleById(articleId);
  const isHero = size === "hero";
  const Icon = ICONS[articleId];
  return (
    <div className={`relative w-full ${isHero ? "h-[210px] sm:h-[260px] rounded-[22px]" : "h-full"} overflow-hidden flex items-center justify-center ${className}`}
      style={{ background: palette?.studioMesh ?? "radial-gradient(circle at 20% 20%, #8de3c5, transparent 55%), linear-gradient(135deg,#d9f6e9,#9dd9c1)" }}>
      <div className="absolute inset-0 opacity-30" style={{ background: "radial-gradient(circle at 80% 75%, white, transparent 40%)" }} />
      <div className="relative flex flex-col items-center text-center px-5">
        <div className={`${isHero ? "w-20 h-20 rounded-[24px]" : "w-14 h-14 rounded-[18px]"} bg-black/10 flex items-center justify-center text-[#10231c] shadow-sm`}>
          <Icon className={isHero ? "w-10 h-10" : "w-7 h-7"} />
        </div>
        <span className={`${isHero ? "mt-5 text-lg" : "mt-3 text-xs"} font-bold tracking-[-0.02em] text-[#10231c]`}>{article.categoryLabel}</span>
        <span className={`${isHero ? "mt-2 text-2xl" : "mt-1 text-sm"} max-w-[440px] font-semibold leading-tight tracking-[-0.04em] text-[#10231c]`}>{article.title}</span>
      </div>
      <span className="absolute bottom-3 right-4 text-[10px] uppercase tracking-[0.16em] font-semibold text-[#10231c]/70">KAMI LAUNCHER · GUIDE</span>
    </div>
  );
}
