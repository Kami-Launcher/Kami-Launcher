declare module "@tauri-apps/api/core" {
  export function invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T>;
  export function convertFileSrc(path: string, protocol?: string): string;
}

declare module "@tauri-apps/api/event" {
  export function listen<T = unknown>(
    event: string,
    handler: (event: { event: string; id: number; payload: T }) => void
  ): Promise<() => void>;
}

declare module "@tauri-apps/api/window" {
  interface BrowserWindow {
    isFullscreen(): Promise<boolean>;
    setFullscreen(enabled: boolean): Promise<void>;
    minimize(): Promise<void>;
    close(): Promise<void>;
    onResized(callback: () => void): Promise<() => void>;
  }
  export function getCurrentWindow(): BrowserWindow;
}

declare module "@tauri-apps/api/webviewWindow" {
  export class WebviewWindow {
    constructor(label: string, options?: Record<string, unknown>);
    static getByLabel(label: string): Promise<WebviewWindow | null>;
    setSize(size: unknown): Promise<void>;
    setFocus(): Promise<void>;
    close(): Promise<void>;
    unmaximize(): Promise<void>;
    center(): Promise<void>;
    innerSize(): Promise<{ width: number; height: number }>;
    scaleFactor(): Promise<number>;
    onResized(callback: () => void): Promise<() => void>;
    once(event: string, handler: (event: unknown) => void): Promise<() => void>;
    onCloseRequested(handler: (event: unknown) => void): Promise<() => void>;
  }
}

declare module "@tauri-apps/api/dpi" {
  export class LogicalSize {
    constructor(width: number, height: number);
    width: number;
    height: number;
  }
}

declare module "@tauri-apps/plugin-dialog" {
  export function open(options?: Record<string, unknown>): Promise<string | string[] | null>;
  export function save(options?: Record<string, unknown>): Promise<string | null>;
}

declare module "@tauri-apps/plugin-opener" {
  export function openUrl(url: string | URL): Promise<void>;
}

// The web entry owns the Vite ambient types; shared root modules are compiled
// from outside the website folder, so keep the minimal ImportMeta shape available here.
declare global {
  interface ImportMetaEnv {
    readonly BASE_URL: string;
    readonly DEV: boolean;
    readonly PROD: boolean;
    readonly MODE: string;
  }
  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}
