
export interface SplinePoint {
  x: number;
  y: number;
}

export function buildSmoothLinePath(points: SplinePoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;

  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const dx = (curr.x - prev.x) * 0.42;
    d += ` C ${(prev.x + dx).toFixed(1)} ${prev.y.toFixed(1)}, ${(curr.x - dx).toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  return d;
}

export function buildSmoothAreaPath(points: SplinePoint[], baselineY: number): string {
  if (points.length === 0) return '';
  const line = buildSmoothLinePath(points);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
}

export interface SparklineGeometry {
  points: SplinePoint[];
  linePath: string;
  areaPath: string;
  endPoint: SplinePoint | null;
  hasSignal: boolean;
}

export function buildSparklineGeometry(
  values: readonly number[],
  width = 84,
  height = 36,
  pad = 4,
): SparklineGeometry {
  const finiteValues = values.filter((v) => Number.isFinite(v));
  const hasSignal = finiteValues.length >= 2 && finiteValues.some((v) => v > 0);
  if (!hasSignal) {
    const midY = Number((height * 0.62).toFixed(1));
    return {
      points: [
        { x: pad, y: midY },
        { x: width - pad, y: midY },
      ],
      linePath: `M ${pad.toFixed(1)} ${midY.toFixed(1)} L ${(width - pad).toFixed(1)} ${midY.toFixed(1)}`,
      areaPath: '',
      endPoint: null,
      hasSignal: false,
    };
  }

  const minVal = Math.min(...finiteValues);
  const maxVal = Math.max(...finiteValues);
  const range = maxVal - minVal;
  const innerW = Math.max(1, width - pad * 2);
  const innerH = Math.max(1, height - pad * 2);
  const stepX = finiteValues.length > 1 ? innerW / (finiteValues.length - 1) : innerW;

  const points: SplinePoint[] = finiteValues.map((val, idx) => {
    const ratio = range <= 0 ? 0.5 : (val - minVal) / range;
    return {
      x: pad + idx * stepX,
      y: pad + (1 - ratio) * innerH,
    };
  });

  return {
    points,
    linePath: buildSmoothLinePath(points),
    areaPath: buildSmoothAreaPath(points, height - 1),
    endPoint: points[points.length - 1] ?? null,
    hasSignal: true,
  };
}
