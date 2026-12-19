export async function open(_options?: Record<string, unknown>): Promise<string | string[] | null> {
  // Native filesystem paths are not exposed to browser pages.
  return null;
}

export async function save(_options?: Record<string, unknown>): Promise<string | null> {
  // Exports that require a native save path are intentionally disabled in web preview mode.
  return null;
}
