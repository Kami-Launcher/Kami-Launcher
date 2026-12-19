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

export function render(_pathname: string): string {
  return renderToString(<StrictMode><App /></StrictMode>);
}

/** Landing page and interactive demo are separate browser routes. */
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
