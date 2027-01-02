import { motion } from "framer-motion";

export function DockSelectionIndicator({
  layoutId,
  className = "inset-0",
  sharedLayout = true,
  behindContent = false,
}: {
  layoutId?: string;
  className?: string;
  sharedLayout?: boolean;
  behindContent?: boolean;
}) {
  return (
    <motion.span
      {...(sharedLayout && layoutId ? { layoutId } : {})}
      initial={sharedLayout ? false : { opacity: 0, scale: 0.88 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 460, damping: 34 }}
      aria-hidden="true"
      style={{ zIndex: behindContent ? -1 : 0 }}
      className={`gl-nav-selection absolute ${className} rounded-full bg-white shadow-sm pointer-events-none`}
    />
  );
}
