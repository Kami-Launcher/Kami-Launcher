import { BLOG_ARTICLES, getArticleById, type ArticleId } from "./gameLauncherBlog";
import { GAME_LAUNCHER_LINKS } from "./gameLauncherData";

const configuredSiteOrigin = import.meta.env.VITE_SITE_ORIGIN?.replace(/\/+$/, "");
export const SITE_ORIGIN =
  configuredSiteOrigin ||
  (import.meta.env.BASE_URL === "/"
    ? "https://kami-launcher.vercel.app"
    : "https://lenomade75.github.io");
export const BASE_PATH = import.meta.env.BASE_URL || "/Kami-Launcher/";

export type RouteView =
  | { kind: "home" }
  | { kind: "blog" }
  | { kind: "article"; id: ArticleId };

export function getBasePrefix(): string {
  const base = import.meta.env.BASE_URL || BASE_PATH;
  return base.endsWith("/") ? base : `${base}/`;
}

export function getHomeHref(hash?: string): string {
  const prefix = getBasePrefix();
  return hash ? `${prefix}${hash}` : prefix;
}

export function getBlogHref(): string {
  return `${getBasePrefix()}blog/`;
}

export function getArticleHref(id: ArticleId): string {
  return `${getBasePrefix()}blog/${id}/`;
}

export function parseRoutePath(pathname: string): RouteView {
  let rel = pathname;
  const prefix = getBasePrefix();
  if (rel.startsWith(prefix)) {
    rel = rel.slice(prefix.length);
  } else if (rel.startsWith(BASE_PATH)) {
    rel = rel.slice(BASE_PATH.length);
  } else if (rel.startsWith("/")) {
    rel = rel.slice(1);
  }
  rel = rel.replace(/\/+$/, "").replace(/^index\.html$/, "");

  if (!rel) return { kind: "home" };
  if (rel === "blog") return { kind: "blog" };
  if (rel.startsWith("blog/")) {
    const slug = rel.slice("blog/".length);
    const match = BLOG_ARTICLES.find((a) => a.id === slug);
    if (match) return { kind: "article", id: match.id };
    return { kind: "blog" };
  }
  return { kind: "home" };
}

export interface PageSeo {
  routePath: string;
  title: string;
  description: string;
  canonical: string;
  ogType: "website" | "article";
  ogImage: string;
  jsonLd: Record<string, unknown>;
}

const PUBLISHER_ORG = {
  "@type": "Organization",
  "@id": `${SITE_ORIGIN}${BASE_PATH}#organization`,
  name: "Kami Launcher",
  url: `${SITE_ORIGIN}${BASE_PATH}`,
  logo: {
    "@type": "ImageObject",
    url: `${SITE_ORIGIN}${BASE_PATH}game-launcher-logo.png`,
    width: 1024,
    height: 1024,
  },
  sameAs: [GAME_LAUNCHER_LINKS.github, GAME_LAUNCHER_LINKS.discord],
};

export function getPageSeo(route: RouteView): PageSeo {
  if (route.kind === "home") {
    const canonical = `${SITE_ORIGIN}${BASE_PATH}`;
    return {
      routePath: "/",
      title: "Kami Launcher — Bibliothèque de jeux PC, captures et outils gaming",
      description:
        "Réunissez vos jeux Steam, Epic, Riot, Rockstar et plus encore. Profitez des Auto-Clips, du replay GPU, de Game Boost, des sauvegardes et des mises à jour silencieuses.",
      canonical,
      ogType: "website",
      ogImage: `${SITE_ORIGIN}${BASE_PATH}game-launcher-cover.png`,
      jsonLd: {
        "@context": "https://schema.org",
        "@graph": [
          PUBLISHER_ORG,
          {
            "@type": "SoftwareApplication",
            "@id": `${canonical}#software`,
            name: "Kami Launcher",
            applicationCategory: "GameApplication",
            operatingSystem: "Windows 10/11, macOS 13+ (Apple Silicon & Intel), Linux",
            description:
              "Launcher PC construit avec Tauri 2 et Rust : bibliothèque multi-sources, Auto-Clips, replay GPU, Game Boost, sauvegardes, synchronisation optionnelle et mises à jour signées.",
            url: canonical,
            downloadUrl: GAME_LAUNCHER_LINKS.release,
            image: `${SITE_ORIGIN}${BASE_PATH}game-launcher-cover.png`,
            screenshot: `${SITE_ORIGIN}${BASE_PATH}screenshots/game-launcher-hero.png`,
            offers: {
              "@type": "Offer",
              price: "0",
              priceCurrency: "USD",
            },
            publisher: { "@id": `${SITE_ORIGIN}${BASE_PATH}#organization` },
          },
        ],
      },
    };
  }

  if (route.kind === "blog") {
    const canonical = `${SITE_ORIGIN}${BASE_PATH}blog/`;
    return {
      routePath: "/blog/",
      title: "Guides Kami Launcher — Installation, bibliothèque et fonctionnalités",
      description:
        "Guides pratiques en français pour installer Kami Launcher, organiser vos jeux, configurer les captures, Game Boost, les sauvegardes et les mises à jour.",
      canonical,
      ogType: "website",
      ogImage: `${SITE_ORIGIN}${BASE_PATH}game-launcher-cover.png`,
      jsonLd: {
        "@context": "https://schema.org",
        "@graph": [
          PUBLISHER_ORG,
          {
            "@type": "CollectionPage",
            name: "Guides Kami Launcher",
            url: canonical,
            description:
              "Tutoriels pratiques pour utiliser toutes les fonctionnalités de Kami Launcher.",
            inLanguage: "fr",
          },
          {
            "@type": "BreadcrumbList",
            itemListElement: [
              {
                "@type": "ListItem",
                position: 1,
                name: "Home",
                item: `${SITE_ORIGIN}${BASE_PATH}`,
              },
              {
                "@type": "ListItem",
                position: 2,
                name: "Blog",
                item: canonical,
              },
            ],
          },
        ],
      },
    };
  }

  const article = getArticleById(route.id);
  const canonical = `${SITE_ORIGIN}${BASE_PATH}blog/${article.id}/`;
  const rawImage = article.mediaType === "screenshot" && article.screenshotSrc
    ? article.screenshotSrc.replace(import.meta.env.BASE_URL || BASE_PATH, "")
    : "game-launcher-cover.png";
  const cleanRelImg = rawImage.replace(/^\/+/, "");
  const ogImage = `${SITE_ORIGIN}${BASE_PATH}${cleanRelImg}`;

  return {
    routePath: `/blog/${article.id}/`,
    title: `${article.title} — Kami Launcher`,
    description:
      article.summary.length > 155
        ? `${article.summary.slice(0, 152)}...`
        : article.summary,
    canonical,
    ogType: "article",
    ogImage,
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        PUBLISHER_ORG,
        {
          "@type": "BlogPosting",
          headline: article.title,
          description: article.summary,
          image: ogImage,
          datePublished: article.dateIso,
          dateModified: article.dateIso,
          inLanguage: "fr",
          author: {
            "@type": "Organization",
            name: "Kami Launcher",
            url: `${SITE_ORIGIN}${BASE_PATH}`,
          },
          publisher: { "@id": `${SITE_ORIGIN}${BASE_PATH}#organization` },
          mainEntityOfPage: {
            "@type": "WebPage",
            "@id": canonical,
          },
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            {
              "@type": "ListItem",
              position: 1,
              name: "Home",
              item: `${SITE_ORIGIN}${BASE_PATH}`,
            },
            {
              "@type": "ListItem",
              position: 2,
              name: "Blog",
              item: `${SITE_ORIGIN}${BASE_PATH}blog/`,
            },
            {
              "@type": "ListItem",
              position: 3,
              name: article.title,
              item: canonical,
            },
          ],
        },
      ],
    },
  };
}
