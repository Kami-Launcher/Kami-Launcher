import { useState } from "react";

/**
 * The picture of a round icon. It keeps its real proportions: its short side fills the circle at 100 % zoom and the rest
 * stays behind the circle, so moving or zooming out shows it. The offset is in % of the circle size.
 * The parent must be `relative` with a fixed size and `overflow-hidden`.
 */
export function RoundIconImage({
  src, alt, zoom, dx, dy, onError,
}: { src: string; alt: string; zoom: number; dx: number; dy: number; onError?: () => void }) {
  const [aspect, setAspect] = useState(1);
  const wide = aspect >= 1;
  return (
    <div aria-hidden={alt ? undefined : true} className="pointer-events-none absolute inset-0" style={{ containerType: "size" }}>
      <img
        src={src}
        alt={alt}
        draggable={false}
        decoding="async"
        onError={onError}
        onLoad={(event) => {
          const { naturalWidth, naturalHeight } = event.currentTarget;
          if (naturalWidth && naturalHeight) setAspect(naturalWidth / naturalHeight);
        }}
        className="absolute left-1/2 top-1/2 max-w-none"
        style={{
          width: wide ? `${aspect * 100}%` : "100%",
          height: wide ? "100%" : `${(1 / aspect) * 100}%`,
          transform: `translate(-50%, -50%) translate(${dx}cqw, ${dy}cqh) scale(${zoom})`,
        }}
      />
    </div>
  );
}
