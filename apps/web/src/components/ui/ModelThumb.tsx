import { useState } from "react";
import type { CustomModelInfo } from "@morpheflow/spec";

/** Props for the square/portrait custom-model preview thumbnail. */
export interface ModelThumbProps {
  /** Model metadata containing optional `previewUrl` and `displayName`. */
  model: CustomModelInfo | null;
  /** Tailwind width/height size classes. */
  sizeClass: string;
}

/**
 * Renders a model preview thumbnail with automatic initials fallback when missing or broken.
 * @param props - Model info and Tailwind dimension class.
 * @returns Preview `<img>` element or initials placeholder box.
 */
export function ModelThumb({ model, sizeClass }: ModelThumbProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = model?.previewUrl ?? null;

  if (src && failedUrl !== src) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={() => setFailedUrl(src)}
        className={`${sizeClass} shrink-0 border border-line bg-bg object-cover`}
      />
    );
  }

  const letters = (model?.displayName ?? "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} grid shrink-0 place-items-center border border-line bg-surface-2 font-mono text-xs text-muted`}
    >
      {letters || "?"}
    </span>
  );
}
