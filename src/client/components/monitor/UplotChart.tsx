import React, { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';

export interface ChartSeriesConfig {
  label: string;
  stroke: string;
  fill?: string;
  valueFormatter?: (val: number) => string;
}

interface UplotChartProps {
  timestamps: number[]; // unix seconds
  seriesData: Array<Array<number | null>>;
  seriesConfigs: ChartSeriesConfig[];
  height?: number;
  yAxisFormatter?: (val: number) => string;
  yRange?: [number, number];
}

export const UplotChart: React.FC<UplotChartProps> = ({
  timestamps,
  seriesData,
  seriesConfigs,
  height = 170,
  yAxisFormatter,
  yRange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const getTextColor = () => {
      const rgb = getComputedStyle(document.documentElement).getPropertyValue('--fs-text-muted').trim();
      return rgb ? `rgb(${rgb})` : '#94a3b8';
    };

    const getGridColor = () => {
      const rgb = getComputedStyle(document.documentElement).getPropertyValue('--fs-border').trim();
      return rgb ? `rgba(${rgb.replace(/\s+/g, ', ')}, 0.45)` : 'rgba(148,163,184,0.2)';
    };

    const width = Math.max(240, el.clientWidth || 320);

    const opts: uPlot.Options = {
      width,
      height,
      padding: [8, 8, 0, 0],
      cursor: {
        drag: { x: false, y: false },
        sync: { key: 'monitor-detail' },
      },
      legend: {
        show: true,
        live: true,
      },
      scales: {
        x: { time: true },
        y: yRange
          ? { range: () => yRange }
          : { auto: true },
      },
      axes: [
        {
          stroke: getTextColor(),
          grid: { stroke: getGridColor(), width: 1 },
          ticks: { stroke: getGridColor(), width: 1 },
          font: '10px ui-monospace, SFMono-Regular, Menlo, monospace',
        },
        {
          stroke: getTextColor(),
          grid: { stroke: getGridColor(), width: 1 },
          ticks: { stroke: getGridColor(), width: 1 },
          size: 52,
          font: '10px ui-monospace, SFMono-Regular, Menlo, monospace',
          values: (_u, vals) =>
            vals.map((v) => (v == null ? '' : yAxisFormatter ? yAxisFormatter(v) : String(v))),
        },
      ],
      series: [
        {},
        ...seriesConfigs.map((cfg) => ({
          label: cfg.label,
          stroke: cfg.stroke,
          fill: cfg.fill,
          width: 1.75,
          spanGaps: true,
          value: (_u: uPlot, val: number) =>
            val == null ? '--' : cfg.valueFormatter ? cfg.valueFormatter(val) : val.toFixed(1),
        })),
      ],
    };

    const data: uPlot.AlignedData = [timestamps, ...seriesData];
    const plot = new uPlot(opts, data, el);
    plotRef.current = plot;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 100 && plotRef.current) {
          plotRef.current.setSize({ width: w, height });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      plot.destroy();
      plotRef.current = null;
    };
  }, [timestamps, seriesData, seriesConfigs, height, yAxisFormatter, yRange]);

  return <div ref={containerRef} className="w-full overflow-hidden text-xs" />;
};
