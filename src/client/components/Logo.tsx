/**
 * BINHI crystal mark and wordmark, supplied by the founder (BINHI-BRAND-001).
 * Masters are in build/brand/; the files served from public/ are made by scripts/brand/make-brand-assets.py.
 * Exactly one image in each variant carries the name, so the logo is announced once.
 */
export function Logo({ compact = false, full = false }: { compact?: boolean; full?: boolean }) {
  if (full) {
    return (
      <span className="logo logo-full">
        <img src="/binhi-icon-256.png" width="104" height="104" alt="" draggable={false} />
        <img src="/binhi-wordmark-full.png" width="260" height="102" alt="BINHI by CHAOS ORIGINS" draggable={false} />
      </span>
    );
  }
  return (
    <span className={`logo ${compact ? "logo-compact" : ""}`}>
      <img src="/binhi-icon-128.png" width="28" height="28" alt={compact ? "BINHI" : ""} draggable={false} />
      {!compact && <img src="/binhi-wordmark.png" width="81" height="28" alt="BINHI" draggable={false} />}
    </span>
  );
}
