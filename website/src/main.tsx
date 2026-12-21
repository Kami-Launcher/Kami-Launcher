import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing #root application mount point.");
const root = rootElement as HTMLElement;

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
    const [{ default: LauncherApp }, { Home, RotateCcw }] = await Promise.all([
      import("../../src/App"),
      import("lucide-react"),
    ]);
    const base = import.meta.env.BASE_URL || "/";
    const embedded = new URLSearchParams(window.location.search).get("embedded") === "1";

    const resetDemo = () => {
      const confirmed = window.confirm(
        "Réinitialiser la démo Kami Launcher ?\n\nTous les réglages, captures, clips épinglés et préférences enregistrés dans ce navigateur seront effacés."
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
        window.location.pathname.slice(0, window.location.pathname.lastIndexOf("/") + 1) || "/", "/") || "/",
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
          <div className="kami-demo-layout">
            <div className="kami-demo-banner">
              <div className="kami-demo-actions">
                <a className="kami-demo-home" href={base} aria-label="Retour au site Kami Launcher">
                  <Home size={15} />
                  <span>Retour au site</span>
                </a>
                <button
                  type="button"
                  className="kami-demo-reset"
                  onClick={resetDemo}
                  aria-label="Réinitialiser la démo"
                  title="Effacer les données du navigateur et réinitialiser la démo"
                >
                  <RotateCcw size={14} />
                  <span>Reset la démo</span>
                </button>
              </div>
              <span className="kami-demo-banner-title">KAMI LAUNCHER <b>/</b> DÉMONSTRATION INTERACTIVE</span>
              <span className="kami-demo-banner-status"><i /> MODE DÉMO</span>
            </div>
            <div className="kami-demo-viewport">
              <LauncherApp />
            </div>
          </div>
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
