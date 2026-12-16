/**
 * 3-tone diagonal lightning shards SVG backdrop matching public/demo/index.html `shards()`.
 * Receives a CSS color or custom property (e.g. "var(--p-slide-1)") so zero Look colors
 * are hard-coded inside components.
 */
export function DemoShardsSvg({
  fill,
  width = 300,
  height = 170,
}: {
  fill: string;
  width?: number;
  height?: number;
}) {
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
