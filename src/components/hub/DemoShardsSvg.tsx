/**
 * Diagonal shards SVG backdrop matching public/demo/index.html `shards()` for Cartoon
 * and refined 2–3 tone diagonal facets for Serious Looks (Stoer, Elegant, Rust) header ribbons
 * and blikvanger corners (P07c #4 & #7).
 */
export function DemoShardsSvg({
  fill,
  width = 300,
  height = 170,
  variant = 'cartoon',
}: {
  fill: string;
  width?: number;
  height?: number;
  variant?: 'cartoon' | 'refined';
}) {
  if (variant === 'refined') {
    return (
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        <rect width={width} height={height} fill="var(--p-shard-1, var(--p-ribbon-1))" opacity="0.28" />
        <polygon
          points={`0,0 ${width * 0.48},0 ${width * 0.28},${height} 0,${height}`}
          fill="var(--p-shard-1, var(--p-accent-solid))"
          opacity="0.34"
        />
        <polygon
          points={`${width * 0.44},0 ${width * 0.72},0 ${width * 0.56},${height} ${width * 0.28},${height}`}
          fill="var(--p-shard-2, var(--p-edge-color))"
          opacity="0.26"
        />
        <polygon
          points={`${width * 0.78},0 ${width},0 ${width},${height} ${width * 0.64},${height}`}
          fill="var(--p-shard-3, var(--p-surface-2))"
          opacity="0.32"
        />
      </svg>
    );
  }

  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <rect width={width} height={height} fill={fill} />
      <polygon
        points={`0,0 ${width * 0.43},0 ${width * 0.13},${height} 0,${height}`}
        fill="rgba(255,255,255,0.16)"
      />
      <polygon
        points={`${width * 0.43},0 ${width * 0.57},0 ${width * 0.33},${height * 0.53} ${width * 0.47},${height * 0.53} ${width * 0.17},${height} ${width * 0.23},${height} ${width * 0.6},${height * 0.47} ${width * 0.45},${height * 0.47} ${width * 0.67},0`}
        fill="rgba(255,255,255,0.08)"
      />
      <polygon
        points={`${width},0 ${width},${height} ${width * 0.77},${height} ${width * 0.9},0`}
        fill="rgba(0,0,0,0.2)"
      />
    </svg>
  );
}
