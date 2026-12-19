let fullscreen = false;

const currentWindow = {
  async isFullscreen() {
    return fullscreen || Boolean(document.fullscreenElement);
  },
  async isMaximized() {
    return false;
  },
  async setFullscreen(enabled: boolean) {
    fullscreen = enabled;
    try {
      if (enabled && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else if (!enabled && document.fullscreenElement) {
        await document.exitFullscreen?.();
      }
    } catch {
      fullscreen = false;
    }
  },
  async minimize() {
    // A browser tab cannot be minimized by a web application.
  },
  async close() {
    // Browsers intentionally prevent a page from closing its own tab.
  },
  async startDragging() {
    // Window dragging belongs to the native desktop application.
  },
  async onResized(callback: () => void) {
    window.addEventListener("resize", callback);
    return () => window.removeEventListener("resize", callback);
  },
  async onFocusChanged(_callback: (event: { payload: { focused: boolean } }) => void) {
    return () => undefined;
  },
  async onCloseRequested(_callback: (event: unknown) => void) {
    return () => undefined;
  },
};

export function getCurrentWindow() {
  return currentWindow;
}
