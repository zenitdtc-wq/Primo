import { useLook } from '@/components/looks/LookProvider';
import { getSectorMotifDefinition } from '@/lib/sectorMotifs';

/**
 * Tilted corner sticker badge showing 1 line-icon from the active sector's motif set.
 * Rendered ONLY in the Speels (Cartoon) Look when `motifsEnabled` is true (P07c #6).
 */
export function SectorMotifSticker({ position = 'top-right' }: { position?: 'top-right' | 'bottom-right' }) {
  const { look, motifsEnabled, categorySlug, businessType } = useLook();

  if (look.slug !== 'cartoon' || !motifsEnabled) {
    return null;
  }

  const def = getSectorMotifDefinition(categorySlug, businessType);

  return (
    <span
      className={`primo-motif-sticker primo-motif-sticker--${position}`}
      data-testid="sector-motif-sticker"
      data-motif={def.key}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 28 28"
        width="26"
        height="26"
        dangerouslySetInnerHTML={{ __html: def.stickerSvg }}
      />
    </span>
  );
}
