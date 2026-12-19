import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "../../src/App";
import "../../src/index.css";
import "./web.css";

document.documentElement.classList.add("kami-web-mode");

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Missing #root application mount point.");
}

createRoot(rootEl).render(
  <StrictMode>
    <>
      <App />
      <div id="kami-web-badge" title="Interface Kami Launcher — données de démonstration">WEB · APERÇU INTERACTIF</div>
    </>
  </StrictMode>
);
