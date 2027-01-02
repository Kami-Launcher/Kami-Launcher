import { motion } from "framer-motion";

export function DockSelectionIndicator({ layoutId }: { layoutId: string }) {
  return (
    <motion.span
      layoutId={layoutId}
      initial={false}
      transition={{ type: "spring", stiffness: 460, damping: 34 }}
      aria-hidden="true"
      className="gl-nav-selection absolute inset-0 rounded-full bg-white shadow-sm pointer-events-none"
    />
  );
}
