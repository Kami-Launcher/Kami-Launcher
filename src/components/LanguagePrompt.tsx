import { motion } from "framer-motion";
import type { AppLanguage } from "../types";
import { LANGUAGE_OPTIONS } from "../lib/i18n";

/** Shown once, on the very first start: the language of the interface is picked before anything else. */
export function LanguagePrompt({ onChoose }: { onChoose: (language: AppLanguage) => void }) {
  return (
    <div className="fixed inset-0 z-[900] flex items-center justify-center bg-black/70 p-6 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Language">
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
        className="flex w-full max-w-sm flex-col gap-5 rounded-3xl bg-zinc-950/90 p-6 shadow-[0_24px_70px_rgba(0,0,0,0.6)]"
      >
        <div className="text-center">
          <div className="text-base font-semibold text-white">Choose your language</div>
          <div className="mt-1 text-xs text-white/50">Choisis ta langue · Elige tu idioma · Sprache wählen · Wybierz język</div>
        </div>
        <div className="flex flex-col gap-2">
          {LANGUAGE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => onChoose(option.id)}
              className="flex h-11 items-center justify-between rounded-full bg-white/[0.07] px-5 text-sm font-medium text-white/90 transition-colors hover:bg-white/15 hover:text-white"
            >
              <span>{option.label}</span>
              <span className="text-xs text-white/40">{option.native}</span>
            </button>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
