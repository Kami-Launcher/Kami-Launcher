type EventPayload<T> = { event: string; id: number; payload: T };
type EventHandler<T> = (event: EventPayload<T>) => void;

export async function listen<T>(eventName: string, handler: EventHandler<T>): Promise<() => void> {
  const eventType = "kami-tauri:" + eventName;
  const listener = (event: Event) => {
    const payload = (event as CustomEvent<T>).detail;
    handler({ event: eventName, id: 0, payload });
  };
  window.addEventListener(eventType, listener);
  return () => window.removeEventListener(eventType, listener);
}

export function emitWebEvent<T>(eventName: string, payload: T): void {
  window.dispatchEvent(new CustomEvent("kami-tauri:" + eventName, { detail: payload }));
}
