export class WebviewWindow {
  constructor(_label: string, _options?: Record<string, unknown>) {}

  static async getByLabel(_label: string): Promise<WebviewWindow | null> {
    return null;
  }

  async setSize(_size: unknown): Promise<void> {}
  async setFocus(): Promise<void> {}
  async close(): Promise<void> {}
  async once(_event: string, _handler: (event: unknown) => void): Promise<() => void> {
    return () => undefined;
  }
  async onCloseRequested(_handler: (event: unknown) => void): Promise<() => void> {
    return () => undefined;
  }
}
