import { motion } from "framer-motion";

export function DockSelectionIndicator({
  layoutId,
  className = "inset-0",
}: {
  layoutId: string;
  className?: string;
}) {
  return (
    <motion.span
      layoutId={layoutId}
      initial={false}
      transition={{ type: "spring", stiffness: 460, damping: 34 }}
      aria-hidden="true"
      className={`gl-nav-selection absolute ${className} rounded-full bg-white shadow-sm pointer-events-none`}
    />
  );
}
