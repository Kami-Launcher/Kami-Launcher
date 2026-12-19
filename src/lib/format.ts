import { getActiveLanguage, pickText } from "./i18n";

/** Shared display formatters; safe in the desktop app and in a normal browser. */
export function formatSize(bytes: number): string {
  const lang = getActiveLanguage();
  if (!bytes || bytes <= 0) return pickText(lang, "Taille inconnue", "Unknown size", "Tamaño desconocido", "Unbekannte Größe");
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} ${pickText(lang, "Go", "GB", "GB", "GB")}`;
  return `${Math.round(bytes / (1024 * 1024))} ${pickText(lang, "Mo", "MB", "MB", "MB")}`;
}

export function formatPlaytime(minutes: number): string {
  if (!minutes || minutes <= 0) return "0 h";
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return hours >= 100 ? `${Math.round(hours)} h` : `${hours.toFixed(1)} h`;
}

export function formatMinutesShort(minutes: number): string {
  if (!minutes || minutes <= 0) return "0 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = Math.round(minutes % 60);
  return remainder > 0 ? `${hours}h ${String(remainder).padStart(2, "0")}m` : `${hours}h`;
}
