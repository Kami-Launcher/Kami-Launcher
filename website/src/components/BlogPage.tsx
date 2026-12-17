import { useEffect, useState } from "react";
import { Search, BookOpen, Clock3 } from "lucide-react";
import {
  BLOG_ARTICLES,
  BLOG_FILTERS,
  type ArticleId,
  type BlogCategory,
} from "../data/gameLauncherBlog";
import type { PaletteConfig } from "../data/gameLauncherData";
import { getArticleHref } from "../data/seo";
import { ArticleCover } from "./ArticleCover";

interface BlogPageProps {
  palette: PaletteConfig;
  onSelectArticle: (id: ArticleId) => void;
}

export function BlogPage({ palette, onSelectArticle }: BlogPageProps) {
  const [filter, setFilter] = useState<"all" | BlogCategory>("all");
  const [query, setQuery] = useState("");

  useEffect(() => { window.scrollTo({ top: 0, behavior: "smooth" }); }, []);

  const q = query.trim().toLowerCase();
  const visibleArticles = BLOG_ARTICLES.filter((article) => {
    if (filter !== "all" && article.category !== filter) return false;
    return !q || article.title.toLowerCase().includes(q) ||
      article.summary.toLowerCase().includes(q) ||
      article.searchKeywords.toLowerCase().includes(q);
  });

  return (
    <main className="w-full max-w-[1280px] mx-auto px-5 sm:px-10 lg:px-14 pt-8 sm:pt-12 pb-24">
      <header className="pt-6 pb-12 sm:pb-16 max-w-[850px]">
        <span className="inline-flex items-center gap-2 rounded-full bg-[#2a2a2a] px-3 py-1.5 text-xs font-semibold text-[#6ce0b8] mb-6">
          <BookOpen className="w-3.5 h-3.5" /> Centre d’aide Kami
        </span>
        <h1 className="font-semibold text-[#f5f5f5] tracking-[-0.055em] leading-[0.94]" style={{ fontSize: "clamp(3rem, 7vw, 5.8rem)" }}>
          Les guides pour aller plus loin.
        </h1>
        <p className="mt-6 max-w-[650px] text-base sm:text-lg leading-relaxed text-[#bdbdbd]">
          Des tutoriels concrets pour installer Kami, organiser tes jeux, configurer les captures et tirer parti des nouveautés.
        </p>
      </header>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-8">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrer les guides">
          {BLOG_FILTERS.map((item) => {
            const active = filter === item.id;
            return <button key={item.id} type="button" aria-pressed={active} onClick={() => setFilter(item.id)}
              className={`px-4 py-[0.7rem] rounded-full text-[13px] font-semibold transition-colors ${active ? "" : "bg-[#2c2c2c] text-[#d4d4d4] hover:bg-[#383838]"}`}
              style={active ? { backgroundColor: palette.primaryHex, color: palette.primaryTextHex } : undefined}>
              {item.label}
            </button>;
          })}
        </div>
        <label className="relative w-full lg:w-[300px]">
          <Search className="w-4 h-4 text-[#8c8c8c] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un guide…" aria-label="Rechercher un guide"
            className="w-full min-h-[44px] rounded-full bg-[#2a2a2a] pl-11 pr-4 text-sm text-[#f5f5f5] placeholder-[#8c8c8c] focus:outline-none focus:bg-[#333333]" />
        </label>
      </div>

      {visibleArticles.length ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6 items-stretch">
          {visibleArticles.map((article) => (
            <a key={article.id} href={getArticleHref(article.id)} onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault(); onSelectArticle(article.id);
            }} className="group flex flex-col min-w-0 p-2 rounded-[1.6rem] bg-[#2a2a2a] hover:bg-[#333333] transition-colors text-left">
              <div className="w-full h-[170px] rounded-[1.2rem] overflow-hidden"><ArticleCover articleId={article.id} size="card" /></div>
              <div className="flex-1 flex flex-col px-3 pt-5 pb-3">
                <span className="text-[11px] uppercase tracking-[0.12em] font-semibold" style={{ color: palette.accentHex }}>{article.categoryLabel}</span>
                <h2 className="mt-3 font-semibold text-[22px] leading-[1.08] tracking-[-0.04em] text-[#f5f5f5] group-hover:text-white">{article.title}</h2>
                <p className="mt-3 text-sm leading-relaxed text-[#a9a9a9]">{article.summary}</p>
                <div className="mt-auto pt-6 flex items-center justify-between text-xs text-[#8f8f8f]">
                  <time dateTime={article.dateIso}>{article.date}</time>
                  <span className="inline-flex items-center gap-1"><Clock3 className="w-3.5 h-3.5" />{article.readTime}</span>
                </div>
              </div>
            </a>
          ))}
        </div>
      ) : (
        <div className="rounded-[1.6rem] bg-[#262626] p-12 text-center space-y-2">
          <p className="text-base font-semibold text-[#f5f5f5]">Aucun guide ne correspond à « {query} ».</p>
          <p className="text-sm text-[#9e9e9e]">Essaie un autre terme ou retire le filtre actif.</p>
        </div>
      )}
    </main>
  );
}
