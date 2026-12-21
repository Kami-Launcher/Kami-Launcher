import { StrictMode, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Home, RotateCcw } from "lucide-react";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing #root application mount point.");
const root = rootElement as HTMLElement;

type DemoChromeLanguage = "fr" | "en";

function detectDemoChromeLanguage(): DemoChromeLanguage {
  if (typeof navigator === "undefined") return "en";
  const languages = [
    ...(Array.isArray(navigator.languages) ? navigator.languages : []),
    navigator.language || "",
  ];
  for (const value of languages) {
    const code = value.trim().toLowerCase().split(/[-_]/)[0];
    if (code === "fr") return "fr";
    if (code === "en") return "en";
  }
  return "en";
}

function DemoLayout({
  base,
  onReset,
  children,
}: {
  base: string;
  onReset: () => void;
  children: ReactNode;
}) {
  const [language, setLanguage] = useState<DemoChromeLanguage>(() => {
    try {
      const selected = localStorage.getItem("kami-web-demo-language-choice");
      if (selected === "fr" || selected === "en") return selected;
    } catch {
      // Use the browser language if storage is unavailable.
    }
    return detectDemoChromeLanguage();
  });

  useEffect(() => {
    const onLanguageChange = (event: Event) => {
      const selected = (event as CustomEvent<string>).detail;
      if (selected === "fr" || selected === "en") setLanguage(selected);
    };
    window.addEventListener("kami-web-demo-language-changed", onLanguageChange);
    return () => window.removeEventListener("kami-web-demo-language-changed", onLanguageChange);
  }, []);

  const english = language === "en";

  return (
    <div className="kami-demo-layout">
      <div className="kami-demo-banner">
        <div className="kami-demo-actions">
          <a className="kami-demo-home" href={base} aria-label={english ? "Back to Kami Launcher website" : "Retour au site Kami Launcher"}>
            <Home size={15} />
            <span>{english ? "Back to website" : "Retour au site"}</span>
          </a>
          <button
            type="button"
            className="kami-demo-reset"
            onClick={onReset}
            aria-label={english ? "Reset the demo" : "Réinitialiser la démo"}
            title={english ? "Clear browser data and reset the demo" : "Effacer les données du navigateur et réinitialiser la démo"}
          >
            <RotateCcw size={14} />
            <span>{english ? "Reset demo" : "Reset la démo"}</span>
          </button>
        </div>
        <span className="kami-demo-banner-title">KAMI LAUNCHER <b>/</b> {english ? "INTERACTIVE DEMO" : "DÉMONSTRATION INTERACTIVE"}</span>
        <span className="kami-demo-banner-status"><i /> {english ? "DEMO MODE" : "MODE DÉMO"}</span>
      </div>
      <div className="kami-demo-viewport">{children}</div>
    </div>
  );
}

function isDemoRoute() {
  const basePath = new URL(import.meta.env.BASE_URL || "/", window.location.origin).pathname.replace(/\/+$/, "");
  const currentPath = window.location.pathname.replace(/\/+$/, "") || "/";
  return currentPath === (basePath + "/demo") || currentPath === "/demo";
}

async function bootstrap() {
  if (isDemoRoute()) {
    document.documentElement.classList.add("kami-demo-mode");
    await import("../../src/index.css");
    await import("./web.css");
    const { default: LauncherApp } = await import("../../src/App");
    const base = import.meta.env.BASE_URL || "/";
    const embedded = new URLSearchParams(window.location.search).get("embedded") === "1";

    const resetDemo = () => {
      const english = document.documentElement.lang === "en";
      const confirmed = window.confirm(
        english
          ? "Reset the Kami Launcher demo?\\n\\nAll settings, captures, pinned clips and preferences saved in this browser will be erased."
          : "Réinitialiser la démo Kami Launcher ?\\n\\nTous les réglages, captures, clips épinglés et préférences enregistrés dans ce navigateur seront effacés."
      );
      if (!confirmed) return;

      // The demo stores its state in browser storage, not in a server account.
      // Clear all storage for this site origin so shared launcher preferences
      // (theme, docks, captures, Medal pins, settings, etc.) return to defaults.
      try { window.localStorage.clear(); } catch { /* storage may be disabled */ }
      try { window.sessionStorage.clear(); } catch { /* storage may be disabled */ }

      // Remove cookies visible to JavaScript for this host and the common
      // paths used by GitHub Pages/Vercel. HttpOnly cookies cannot be cleared
      // from browser JavaScript and are not used by the demo.
      const cookieNames = document.cookie
        .split(";")
        .map((cookie) => cookie.trim().split("=")[0])
        .filter(Boolean);
      const hostname = window.location.hostname;
      const basePath = new URL(base, window.location.origin).pathname;
      const paths = new Set([
        "/",
        basePath || "/",
        window.location.pathname || "/",
        window.location.pathname.slice(0, window.location.pathname.lastIndexOf("/") + 1) || "/",
      ]);
      for (const name of cookieNames) {
        for (const path of paths) {
          const cookie = `${name}=; Max-Age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${path}; SameSite=Lax`;
          try { document.cookie = cookie; } catch { /* ignore inaccessible cookie paths */ }
          try { document.cookie = `${cookie}; domain=${hostname}`; } catch { /* ignore invalid domain scope */ }
          try { document.cookie = `${cookie}; domain=.${hostname}`; } catch { /* ignore invalid domain scope */ }
        }
      }

      window.location.reload();
    };
    createRoot(root).render(
      <StrictMode>
        {embedded ? (
          <LauncherApp />
        ) : (
          <DemoLayout base={base} onReset={resetDemo}>
            <LauncherApp />
          </DemoLayout>
        )}
      </StrictMode>
    );
    return;
  }

  document.documentElement.classList.add("kami-landing-mode");
  await import("./index.css");
  const { default: LandingPage } = await import("./App");
  createRoot(root).render(
    <StrictMode>
      <LandingPage />
    </StrictMode>
  );
}

void bootstrap().catch((error) => {
  console.error("Kami Website failed to start:", error);
  root.textContent = "Kami Launcher n’a pas pu démarrer. Rechargez la page.";
});
