import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Eye,
  Heart,
  MessageSquare,
  TrendingUp,
  Upload,
  Users,
} from 'lucide-react';
import type { ManagedPage, PageMetricSnapshot } from '@shared/types';
import { api } from '@/lib/api';
import { cn, formatNumber } from '@/lib/utils';

interface AnalyticsViewProps {
  pages: ManagedPage[];
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

type MetricKey = 'views' | 'followers' | 'postInteractions' | 'likes';

const METRIC_META: Record<
  MetricKey,
  {
    label: string;
    apiHint: string;
    stroke: string;
    fill: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  views: {
    label: 'Lượt xem',
    apiHint: 'page_media_view (ngày) / cộng dồn Sandbox',
    stroke: '#2563eb',
    fill: '#dbeafe',
    icon: Eye,
  },
  followers: {
    label: 'Lượt theo dõi',
    apiHint: 'page_follows',
    stroke: '#16a34a',
    fill: '#dcfce7',
    icon: Users,
  },
  postInteractions: {
    label: 'Tương tác bài viết',
    apiHint: 'interactions',
    stroke: '#d97706',
    fill: '#fef3c7',
    icon: MessageSquare,
  },
  likes: {
    label: 'Lượt like',
    apiHint: 'likes',
    stroke: '#dc2626',
    fill: '#fee2e2',
    icon: Heart,
  },
};

export function AnalyticsView({ pages, onNotify }: AnalyticsViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>('all');
  const [days, setDays] = useState<number>(14);
  const [activeMetric, setActiveMetric] = useState<MetricKey>('views');
  const [snapshots, setSnapshots] = useState<PageMetricSnapshot[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [capturing, setCapturing] = useState<boolean>(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const loadSnapshots = async (pageId = selectedPageId, rangeDays = days) => {
    setLoading(true);
    try {
      const res = await api.getMetricSnapshots({ pageDbId: pageId, days: rangeDays });
      setSnapshots(res.items);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể tải dữ liệu xu hướng', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSnapshots(selectedPageId, days);
  }, [selectedPageId, days]);

  const handleCaptureNow = async () => {
    setCapturing(true);
    try {
      const res = await api.captureSnapshotsNow(
        selectedPageId === 'all' ? undefined : [selectedPageId]
      );
      await loadSnapshots(selectedPageId, days);
      onNotify(`Đã cập nhật snapshot ngày ${res.dateKey} cho ${res.capturedCount} Page`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Chụp snapshot thất bại', 'error');
    } finally {
      setCapturing(false);
    }
  };

  const handleExportCsv = () => {
    window.open(
      `/api/analytics/snapshots/export?pageDbId=${encodeURIComponent(selectedPageId)}&days=${days}`,
      '_blank',
      'noopener'
    );
    onNotify('Đang xuất báo cáo xu hướng (.csv)...', 'info');
  };

  const kpis = useMemo(() => {
    const first = snapshots[0];
    const last = snapshots[snapshots.length - 1];
    const calc = (key: MetricKey) => {
      const latestVal = last ? last[key] : 0;
      const startVal = first ? first[key] : 0;
      const delta = latestVal - startVal;
      const pct = startVal > 0 ? Math.round((delta / startVal) * 1000) / 10 : 0;
      return { latestVal, delta, pct };
    };
    return {
      views: calc('views'),
      followers: calc('followers'),
      postInteractions: calc('postInteractions'),
      likes: calc('likes'),
    };
  }, [snapshots]);

  // Pure SVG chart geometry (zero dependencies — C9)
  const chart = useMemo(() => {
    const W = 820;
    const H = 260;
    const padL = 56;
    const padR = 20;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const values = snapshots.map((s) => s[activeMetric]);
    const rawMax = values.length > 0 ? Math.max(...values) : 100;
    const rawMin = values.length > 0 ? Math.min(...values) : 0;
    const span = Math.max(1, rawMax - rawMin);
    const yMin = Math.max(0, Math.floor(rawMin - span * 0.12));
    const yMax = Math.ceil(rawMax + span * 0.12) || 10;
    const ySpan = Math.max(1, yMax - yMin);

    const points = snapshots.map((s, idx) => {
      const x =
        snapshots.length === 1
          ? padL + plotW / 2
          : padL + (idx / (snapshots.length - 1)) * plotW;
      const y = padT + plotH - ((s[activeMetric] - yMin) / ySpan) * plotH;
      return { x, y, item: s };
    });

    const linePath = points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      points.length > 0
        ? `${linePath} L ${points[points.length - 1]!.x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0]!.x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      y: padT + plotH - t * plotH,
      value: Math.round(yMin + t * ySpan),
    }));

    return { W, H, padL, padR, padT, padB, plotH, points, linePath, areaPath, yTicks };
  }, [snapshots, activeMetric]);

  const meta = METRIC_META[activeMetric];
  const hoveredPoint = hoveredIdx !== null ? chart.points[hoveredIdx] : null;

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Chọn Page xem báo cáo xu hướng"
            value={selectedPageId}
            onChange={(e) => setSelectedPageId(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">Tất cả Page ({pages.length})</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {[7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={cn(
                  'rounded-md px-3 py-1.5 font-medium tabular-nums transition-colors',
                  days === d
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {d} ngày
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={capturing}
            onClick={handleCaptureNow}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Camera className="size-3.5" />
            <span>{capturing ? 'Đang chụp...' : 'Chụp snapshot hôm nay'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="size-3.5 text-slate-500" />
            <span>Xuất CSV</span>
          </button>
        </div>
      </section>

      {/* 4 KPI Summary Cards */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(['views', 'followers', 'postInteractions', 'likes'] as MetricKey[]).map((key) => {
          const info = METRIC_META[key];
          const Icon = info.icon;
          const stat = kpis[key];
          const selected = activeMetric === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActiveMetric(key)}
              className={cn(
                'flex flex-col rounded-xl border bg-white p-4 text-left shadow-xs transition-colors',
                selected
                  ? 'border-blue-600 ring-2 ring-blue-500/15'
                  : 'border-slate-200 hover:border-slate-300'
              )}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">{info.label}</span>
                <Icon className="size-4 text-slate-400" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
                <span className="text-2xl font-bold text-slate-900">
                  {formatNumber(stat.latestVal)}
                </span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-xs font-semibold',
                    stat.delta >= 0
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-red-50 text-red-700'
                  )}
                >
                  {stat.delta >= 0 ? '+' : ''}
                  {stat.pct}%
                </span>
              </div>
              <span className="mt-1 font-mono text-[11px] text-slate-400">
                Meta v25: {info.apiHint}
              </span>
            </button>
          );
        })}
      </section>

      {/* Pure SVG Trend Chart */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="size-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Xu hướng {meta.label} ({days} ngày gần nhất)
            </h2>
          </div>
          {hoveredPoint && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-900 px-3 py-1 text-xs text-white tabular-nums">
              <span className="font-semibold">{hoveredPoint.item.snapshotDate}</span>
              <span>Xem: {formatNumber(hoveredPoint.item.views)}</span>
              <span>Theo dõi: {formatNumber(hoveredPoint.item.followers)}</span>
              <span>Tương tác: {formatNumber(hoveredPoint.item.postInteractions)}</span>
            </div>
          )}
        </div>

        {loading ? (
          <div className="h-64 animate-pulse rounded-lg bg-slate-100" />
        ) : snapshots.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 text-sm text-slate-500">
            <p>Chưa có snapshot chỉ số cho lựa chọn này.</p>
            <button
              type="button"
              onClick={handleCaptureNow}
              className="mt-2 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Chụp snapshot ngay
            </button>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chart.W} ${chart.H}`}
              role="img"
              aria-label={`Biểu đồ xu hướng ${meta.label}`}
              className="h-64 w-full min-w-[540px]"
            >
              {/* Horizontal Gridlines & Y Labels */}
              {chart.yTicks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={chart.padL}
                    x2={chart.W - chart.padR}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="#e2e8f0"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={chart.padL - 8}
                    y={tick.y + 4}
                    textAnchor="end"
                    fontSize={11}
                    fill="#64748b"
                  >
                    {formatNumber(tick.value)}
                  </text>
                </g>
              ))}

              {/* Area & Line */}
              <path d={chart.areaPath} fill={meta.fill} fillOpacity={0.5} />
              <path
                d={chart.linePath}
                fill="none"
                stroke={meta.stroke}
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Interactive Data Points & X Labels */}
              {chart.points.map((pt, idx) => {
                const showXLabel =
                  snapshots.length <= 10 ||
                  idx === 0 ||
                  idx === snapshots.length - 1 ||
                  idx % Math.ceil(snapshots.length / 7) === 0;
                const isHovered = hoveredIdx === idx;
                return (
                  <g
                    key={pt.item.snapshotDate}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isHovered ? 6 : 3.5}
                      fill={isHovered ? meta.stroke : '#ffffff'}
                      stroke={meta.stroke}
                      strokeWidth={2}
                    />
                    <rect
                      x={pt.x - 14}
                      y={chart.padT}
                      width={28}
                      height={chart.plotH}
                      fill="transparent"
                    />
                    {showXLabel && (
                      <text
                        x={pt.x}
                        y={chart.H - 10}
                        textAnchor="middle"
                        fontSize={11}
                        fill="#64748b"
                      >
                        {pt.item.snapshotDate.slice(5)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </section>

      {/* Daily Snapshot Breakdown Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Chi tiết chỉ số theo ngày</h3>
        </div>
        <div className="max-h-72 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-600">
              <tr className="border-b border-slate-200">
                <th className="px-4 py-2.5 font-semibold">Ngày (VN)</th>
                <th className="px-3 py-2.5 text-right font-semibold">Lượt like</th>
                <th className="px-3 py-2.5 text-right font-semibold">Lượt theo dõi</th>
                <th className="px-3 py-2.5 text-right font-semibold">Lượt xem</th>
                <th className="px-4 py-2.5 text-right font-semibold">Lượng tương tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {[...snapshots].reverse().map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-medium text-slate-800">{s.snapshotDate}</td>
                  <td className="px-3 py-2 text-right text-slate-700">{formatNumber(s.likes)}</td>
                  <td className="px-3 py-2 text-right font-medium text-emerald-700">
                    {formatNumber(s.followers)}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-blue-700">
                    {formatNumber(s.views)}
                  </td>
                  <td className="px-4 py-2 text-right text-slate-800">
                    {formatNumber(s.postInteractions)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
