import { useEffect } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, Video } from "lucide-react";
import { BLOG_ARTICLES, getArticleById, type ArticleId } from "../data/gameLauncherBlog";
import type { PaletteConfig } from "../data/gameLauncherData";
import { getArticleHref, getBlogHref, getHomeHref } from "../data/seo";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { ArticleCover } from "./ArticleCover";

interface ArticlePageProps {
  articleId: ArticleId;
  from: "home" | "blog";
  palette: PaletteConfig;
  onBack: () => void;
  onOpenBlog: () => void;
  onSelectArticle: (id: ArticleId) => void;
}

export function ArticlePage({ articleId, from, palette, onBack, onOpenBlog, onSelectArticle }: ArticlePageProps) {
  const article = getArticleById(articleId);
  const idx = BLOG_ARTICLES.findIndex((item) => item.id === article.id);
  const nextArticle = idx >= 0 && idx < BLOG_ARTICLES.length - 1 ? BLOG_ARTICLES[idx + 1] : BLOG_ARTICLES[0];

  useEffect(() => { window.scrollTo({ top: 0, behavior: "smooth" }); }, [articleId]);

  return (
    <main className="w-full max-w-[820px] mx-auto px-5 sm:px-8 pt-10 sm:pt-14 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-10">
        <a href={from === "blog" ? getBlogHref() : getHomeHref("#ecosystem")} onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault(); onBack();
        }} className="game-launcher-press inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#2c2c2c] hover:bg-[#383838] text-sm font-medium text-[#f5f5f5]">
          <ArrowLeft className="w-4 h-4" />{from === "blog" ? "Tous les guides" : "Retour"}
        </a>
        {from !== "blog" && <a href={getBlogHref()} onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault(); onOpenBlog();
        }} className="text-sm font-medium hover:opacity-75" style={{ color: palette.accentHex }}>Tous les guides →</a>}
      </div>

      <article>
        <header className="space-y-4 mb-8">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center rounded-full bg-[#2a2a2a] px-3 py-1 font-semibold" style={{ color: palette.accentHex }}>{article.categoryLabel}</span>
            <time dateTime={article.dateIso} className="text-[#9e9e9e] font-medium">{article.date}</time>
            <span className="text-[#6e6e6e]">·</span><span className="font-mono text-[#9e9e9e]">{article.readTime}</span>
          </div>
          <h1 className="font-semibold text-[34px] sm:text-[48px] leading-[1.04] tracking-[-0.05em] text-[#f5f5f5]" style={{ textWrap: "balance" }}>{article.title}</h1>
          <p className="text-lg leading-relaxed text-[#c8c8c8]">{article.summary}</p>
        </header>

        <div className="mb-8"><ArticleCover articleId={article.id} size="hero" palette={palette} /></div>

        <aside className="mb-10 rounded-[22px] border border-dashed border-white/20 bg-[#252525] p-5 sm:p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#f5f5f5]">
            {article.mediaPlaceholder.kind === "video" ? <Video className="w-4 h-4" /> : <ImagePlus className="w-4 h-4" />}
            {article.mediaPlaceholder.title}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#a9a9a9]">
            Emplacement réservé pour {article.mediaPlaceholder.kind === "video" ? "la vidéo" : "la capture"} : <code className="text-[#d5d5d5]">{article.mediaPlaceholder.path}</code>
          </p>
          <p className="mt-2 text-xs text-[#777]">Le bloc sera remplacé par le média dès que le fichier sera ajouté au site.</p>
        </aside>

        <MarkdownRenderer content={article.markdown} palette={palette} />

        <footer className="mt-14 pt-8 border-t border-white/[0.08] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <a href={from === "blog" ? getBlogHref() : getHomeHref("#ecosystem")} onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault(); onBack();
          }} className="game-launcher-press inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#2c2c2c] hover:bg-[#383838] text-sm font-semibold text-[#f5f5f5]">
            <ArrowLeft className="w-4 h-4" />Retour aux guides
          </a>
          {nextArticle && nextArticle.id !== article.id && <a href={getArticleHref(nextArticle.id)} onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault(); onSelectArticle(nextArticle.id);
          }} className="game-launcher-press inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#262626] hover:bg-[#323232] text-sm font-medium text-[#e4e4e4]">
            <span className="truncate max-w-[260px]">Guide suivant : {nextArticle.title}</span><ArrowRight className="w-4 h-4 shrink-0" />
          </a>}
        </footer>
      </article>
    </main>
  );
}
