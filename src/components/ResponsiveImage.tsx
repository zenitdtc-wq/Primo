import type { CSSProperties } from 'react';
import { buildResponsiveImageSrcSet } from '@/lib/imageResize';

export type ResponsiveImageSlot = 'cover' | 'product' | 'story' | 'logo';

export interface ResponsiveImageProps {
  src: string;
  alt: string;
  slot: ResponsiveImageSlot;
  focalX?: number | null;
  focalY?: number | null;
  priority?: boolean;
  className?: string;
  style?: CSSProperties;
  testId?: string;
}

const SLOT_SIZES: Record<ResponsiveImageSlot, string> = {
  cover: '(min-width: 1024px) 100vw, (min-width: 768px) 768px, 100vw',
  product: '(min-width: 768px) 240px, 45vw',
  story: '(min-width: 768px) 320px, 90vw',
  logo: '96px',
};

export function clampFocal(value: number | null | undefined): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0.5;
  return Math.min(1, Math.max(0, n));
}

export function formatFocalObjectPosition(
  focalX?: number | null,
  focalY?: number | null,
): string {
  const x = Math.round(clampFocal(focalX) * 100);
  const y = Math.round(clampFocal(focalY) * 100);
  return `${x}% ${y}%`;
}

/**
 * Shared responsive image renderer (PRIMO_SPEC.md §11.3):
 * - Cover / product / story slots use `object-fit: cover` + `object-position` from focal point.
 * - Logos use `object-fit: contain` and are never cropped.
 * - Automatically attaches 480w / 960w / 1600w `srcSet` and slot `sizes` for Primo WebP uploads.
 */
export function ResponsiveImage({
  src,
  alt,
  slot,
  focalX = 0.5,
  focalY = 0.5,
  priority = false,
  className,
  style,
  testId,
}: ResponsiveImageProps) {
  const { src: resolvedSrc, srcSet } = buildResponsiveImageSrcSet(src);
  const isLogo = slot === 'logo';
  const objectPosition = isLogo ? '50% 50%' : formatFocalObjectPosition(focalX, focalY);

  return (
    <img
      src={resolvedSrc}
      srcSet={srcSet}
      sizes={srcSet ? SLOT_SIZES[slot] : undefined}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding={priority ? 'sync' : 'async'}
      fetchPriority={priority ? 'high' : undefined}
      className={className}
      data-testid={testId}
      data-focal-x={isLogo ? undefined : clampFocal(focalX).toFixed(3)}
      data-focal-y={isLogo ? undefined : clampFocal(focalY).toFixed(3)}
      style={{
        display: 'block',
        width: '100%',
        height: '100%',
        objectFit: isLogo ? 'contain' : 'cover',
        objectPosition,
        ...style,
      }}
    />
  );
}
