import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import App from "./App";
import { BASE_PATH, SITE_ORIGIN, getPageSeo, type PageSeo } from "./data/seo";

export interface PrerenderRoute {
  outFile: string;
  pathname: string;
  lastmod: string;
  priority: string;
  seo: PageSeo;
}

export function render(pathname: string): string {
  return renderToString(<StrictMode><App initialPath={pathname} /></StrictMode>);
}

/** The replacement website is a single, anchor-navigated experience. */
export function getPrerenderRoutes(): PrerenderRoute[] {
  return [{
    outFile: "index.html",
    pathname: BASE_PATH,
    lastmod: "2026-12-19",
    priority: "1.0",
    seo: getPageSeo({ kind: "home" }),
  }];
}

export const SITEMAP_ORIGIN = SITE_ORIGIN;
