export class WebviewWindow {
  constructor(_label: string, _options?: Record<string, unknown>) {}

  static async getByLabel(_label: string): Promise<WebviewWindow | null> {
    return null;
  }

  async setSize(_size: unknown): Promise<void> {}
  async setFocus(): Promise<void> {}
  async close(): Promise<void> {}
  async unmaximize(): Promise<void> {}
  async center(): Promise<void> {}
  async innerSize(): Promise<{ width: number; height: number }> {
    return { width: window.innerWidth, height: window.innerHeight };
  }
  async scaleFactor(): Promise<number> {
    return window.devicePixelRatio || 1;
  }
  async onResized(handler: () => void): Promise<() => void> {
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }
  async once(_event: string, _handler: (event: unknown) => void): Promise<() => void> {
    return () => undefined;
  }
  async onCloseRequested(_handler: (event: unknown) => void): Promise<() => void> {
    return () => undefined;
  }
}
