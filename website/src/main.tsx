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
    const [{ default: LauncherApp }, { Home }] = await Promise.all([
      import("../../src/App"),
      import("lucide-react"),
    ]);
    const base = import.meta.env.BASE_URL || "/";
    const embedded = new URLSearchParams(window.location.search).get("embedded") === "1";
    createRoot(root).render(
      <StrictMode>
        {embedded ? (
          <LauncherApp />
        ) : (
          <div className="kami-demo-layout">
            <div className="kami-demo-banner">
              <a className="kami-demo-home" href={base} aria-label="Retour au site Kami Launcher">
                <Home size={15} />
                <span>Retour au site</span>
              </a>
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
