import React, { useMemo, useState } from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  JobRecord,
  ManagedPage,
  PagePostRuntimeStatus,
  PostConfig,
  PostDistribution,
  PostLog,
  PostMode,
  PostTemplate,
} from '@shared/types';
import { countSpintaxVariations, resolveSpintax } from '@shared/spintax';
import { api } from '@/lib/api';
import { cn, formatDateTime } from '@/lib/utils';
import { AppCheckbox, ConfirmAlertDialog, StartStopButton } from './ui/Primitives';

interface Step4PostGroupsProps {
  pages: ManagedPage[];
  templates: PostTemplate[];
  postLogs: PostLog[];
  pagePostStatuses: Record<string, PagePostRuntimeStatus>;
  activePostJob: JobRecord | null;
  defaultMaxPostsPerDay: number;
  onRefreshLogs: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function Step4PostGroups({
  pages,
  templates,
  postLogs,
  pagePostStatuses,
  activePostJob,
  defaultMaxPostsPerDay,
  onRefreshLogs,
  onNotify,
}: Step4PostGroupsProps) {
  const [configOpen, setConfigOpen] = useState(true);
  const [safetyOpen, setSafetyOpen] = useState(true);
  const [mode, setMode] = useState<PostMode>('joined_groups');
  const [distribution, setDistribution] = useState<PostDistribution>('custom');
  const [maxGroupsPerPage, setMaxGroupsPerPage] = useState<number>(5);
  const [postsPerGroup, setPostsPerGroup] = useState<number>(1);
  const [customGroupIdsRaw, setCustomGroupIdsRaw] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(templates[0]?.id ?? '');
  const [inlineContent, setInlineContent] = useState('');
  const [previewSeed, setPreviewSeed] = useState(0);

  // SafeGuard anti-lock settings (S1-S5)
  const [delayMinSeconds, setDelayMinSeconds] = useState<number>(30);
  const [delayMaxSeconds, setDelayMaxSeconds] = useState<number>(60);
  const [batchSize, setBatchSize] = useState<number>(5);
  const [batchCooldownSeconds, setBatchCooldownSeconds] = useState<number>(180);
  const [maxPostsPerPagePerDay, setMaxPostsPerPagePerDay] = useState<number>(defaultMaxPostsPerDay || 10);
  const [dedupeWindowHours, setDedupeWindowHours] = useState<number>(24);
  const [groupCooldownHours, setGroupCooldownHours] = useState<number>(12);
  const [maxConsecutiveErrors, setMaxConsecutiveErrors] = useState<number>(3);
  const [requireUniqueSpintax, setRequireUniqueSpintax] = useState<boolean>(true);

  const [selectedPageIds, setSelectedPageIds] = useState<string[]>(() =>
    pages.slice(0, 2).map((p) => p.id)
  );
  const [clearLogsOpen, setClearLogsOpen] = useState(false);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId]
  );

  const activeContentSource = inlineContent.trim() || activeTemplate?.content || '';
  const spintaxVariations = useMemo(
    () => countSpintaxVariations(activeContentSource),
    [activeContentSource]
  );

  const spintaxPreview = useMemo(() => {
    void previewSeed;
    return activeContentSource ? resolveSpintax(activeContentSource) : '';
  }, [activeContentSource, previewSeed]);

  // S5: Pre-flight Risk Analyzer
  const riskAssessment = useMemo(() => {
    const warnings: string[] = [];
    let score = 100;

    if (delayMinSeconds < 15) {
      score -= 35;
      warnings.push('Giãn cách dưới 15 giây dễ bị bộ lọc tốc độ Facebook đánh dấu tự động.');
    } else if (delayMinSeconds < 25) {
      score -= 15;
      warnings.push('Khuyến nghị giãn cách tối thiểu 30–60 giây cho mỗi bài đăng.');
    }

    if (delayMaxSeconds <= delayMinSeconds) {
      score -= 10;
      warnings.push('Nên đặt khoảng ngẫu nhiên (Min < Max) để tránh nhịp đăng cố định giống bot.');
    }

    if (batchSize === 0 || batchCooldownSeconds < 60) {
      score -= 15;
      warnings.push('Nên bật nghỉ giải lao theo đợt (ví dụ 5 bài nghỉ 180 giây).');
    }

    const plannedPerPage = maxGroupsPerPage * postsPerGroup;
    if (plannedPerPage > maxPostsPerPagePerDay) {
      score -= 20;
      warnings.push(
        `Dự kiến ${plannedPerPage} bài/Page vượt hạn mức ngày (${maxPostsPerPagePerDay}) — các bài dư sẽ được SafeGuard tự bỏ qua.`
      );
    }

    if (spintaxVariations < Math.min(plannedPerPage, 4)) {
      score -= 25;
      warnings.push(
        `Nội dung chỉ có ${spintaxVariations} biến thể Spintax — dễ kích hoạt lỗi 368 (trùng lặp nội dung).`
      );
    }

    if (dedupeWindowHours === 0 || groupCooldownHours === 0) {
      score -= 15;
      warnings.push('Đang tắt chống trùng nội dung hoặc giãn cách nhóm.');
    }

    const level: 'safe' | 'caution' | 'danger' =
      score >= 80 ? 'safe' : score >= 55 ? 'caution' : 'danger';

    return { score: Math.max(0, score), level, warnings };
  }, [
    delayMinSeconds,
    delayMaxSeconds,
    batchSize,
    batchCooldownSeconds,
    maxGroupsPerPage,
    postsPerGroup,
    maxPostsPerPagePerDay,
    spintaxVariations,
    dedupeWindowHours,
    groupCooldownHours,
  ]);

  const applySafePreset = () => {
    setDelayMinSeconds(30);
    setDelayMaxSeconds(60);
    setBatchSize(5);
    setBatchCooldownSeconds(180);
    setMaxPostsPerPagePerDay(10);
    setDedupeWindowHours(24);
    setGroupCooldownHours(12);
    setMaxConsecutiveErrors(3);
    setRequireUniqueSpintax(true);
    onNotify('Đã áp dụng cấu hình SafeGuard an toàn chuẩn', 'success');
  };

  const applyFastSandboxPreset = () => {
    setDelayMinSeconds(1);
    setDelayMaxSeconds(2);
    setBatchSize(10);
    setBatchCooldownSeconds(0);
    setGroupCooldownHours(0);
    onNotify('Đã chuyển sang tốc độ nhanh (chỉ dùng thử nghiệm Sandbox)', 'info');
  };

  const allPagesSelected =
    pages.length > 0 && pages.every((p) => selectedPageIds.includes(p.id));
  const somePagesSelected =
    !allPagesSelected && pages.some((p) => selectedPageIds.includes(p.id));

  const handleStartPosting = async () => {
    if (selectedPageIds.length === 0) {
      onNotify('Vui lòng chọn ít nhất 1 Page để bắt đầu đăng bài', 'error');
      return;
    }

    const customGroupIds = customGroupIdsRaw
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (mode === 'custom_group_ids' && customGroupIds.length === 0) {
      onNotify('Vui lòng nhập ít nhất 1 ID nhóm khi chọn chế độ danh sách ID', 'error');
      return;
    }

    const effectivePostsPerGroup = groupCooldownHours > 0 ? 1 : Math.max(1, postsPerGroup);

    const config: PostConfig = {
      mode,
      distribution,
      maxGroupsPerPage: Math.max(1, maxGroupsPerPage),
      postsPerGroup: effectivePostsPerGroup,
      delaySeconds: Math.max(1, delayMinSeconds),
      customGroupIds,
      templateId: inlineContent.trim() ? null : selectedTemplateId || null,
      inlineContent: inlineContent.trim(),
      mediaUrl: activeTemplate?.mediaUrl ?? '',
      linkUrl: activeTemplate?.linkUrl ?? '',
      safety: {
        delayMinSeconds: Math.max(1, delayMinSeconds),
        delayMaxSeconds: Math.max(delayMinSeconds, delayMaxSeconds),
        batchSize: Math.max(0, batchSize),
        batchCooldownSeconds: Math.max(0, batchCooldownSeconds),
        maxPostsPerPagePerDay: Math.max(1, maxPostsPerPagePerDay),
        dedupeWindowHours: Math.max(0, dedupeWindowHours),
        groupCooldownHours: Math.max(0, groupCooldownHours),
        maxConsecutiveErrors: Math.max(1, maxConsecutiveErrors),
        requireUniqueSpintax,
      },
    };

    try {
      await api.startPostGroups(selectedPageIds, config);
      onNotify('Bắt đầu hành động thành công', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể bắt đầu đăng bài', 'error');
    }
  };

  const handleStopPosting = async () => {
    if (!activePostJob) return;
    await api.stopJob(activePostJob.id);
    onNotify('Đang dừng chiến dịch đăng nhóm...', 'info');
  };

  const handleExportReport = () => {
    window.open('/api/post-logs/export', '_blank', 'noopener');
    onNotify('Đang xuất báo cáo đăng nhóm (.csv)...', 'info');
  };

  const handleClearLogs = async () => {
    await api.clearPostLogs();
    setClearLogsOpen(false);
    await onRefreshLogs();
    onNotify('Đã xóa lịch sử đăng bài', 'info');
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Column: Config + SafeGuard */}
        <div className="space-y-4 lg:col-span-5 xl:col-span-4">
          {/* Collapsible "Cấu hình khi đăng bài" Card */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <button
              type="button"
              onClick={() => setConfigOpen((o) => !o)}
              className="flex w-full items-center justify-between border-b border-blue-100 bg-blue-50/80 px-4 py-3 text-left"
            >
              <span className="text-sm font-semibold text-blue-900">Cấu hình khi đăng bài</span>
              {configOpen ? (
                <ChevronUp className="size-4 text-blue-700" />
              ) : (
                <ChevronDown className="size-4 text-blue-700" />
              )}
            </button>

            {configOpen && (
              <div className="space-y-4 p-4">
                <div>
                  <select
                    aria-label="Chế độ chọn nhóm đăng bài"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as PostMode)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    <option value="joined_groups">Đăng theo nhóm đã tham gia</option>
                    <option value="selected_groups">Đăng theo nhóm đã chọn (từ Bước 3)</option>
                    <option value="custom_group_ids">Đăng theo danh sách ID nhóm</option>
                  </select>
                </div>

                {mode === 'custom_group_ids' && (
                  <div>
                    <label htmlFor="custom-gids" className="block text-xs font-medium text-slate-700">
                      Danh sách ID nhóm (mỗi dòng 1 ID)
                    </label>
                    <textarea
                      id="custom-gids"
                      rows={3}
                      value={customGroupIdsRaw}
                      onChange={(e) => setCustomGroupIdsRaw(e.target.value)}
                      placeholder={'149283746102931\n149283746102932'}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>
                )}

                <RadioGroup.Root
                  value={distribution}
                  onValueChange={(v) => setDistribution(v as PostDistribution)}
                  className="space-y-2.5"
                >
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
                    <RadioGroup.Item
                      value="random"
                      className="flex size-4 items-center justify-center rounded-full border border-[var(--line)] bg-[rgb(var(--g)/0.65)] data-[state=checked]:!border-[var(--accent)] data-[state=checked]:!bg-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    >
                      <RadioGroup.Indicator className="size-1.5 rounded-full !bg-white" />
                    </RadioGroup.Item>
                    <span>Đăng ngẫu nhiên nhóm đã tham gia</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
                    <RadioGroup.Item
                      value="custom"
                      className="flex size-4 items-center justify-center rounded-full border border-[var(--line)] bg-[rgb(var(--g)/0.65)] data-[state=checked]:!border-[var(--accent)] data-[state=checked]:!bg-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    >
                      <RadioGroup.Indicator className="size-1.5 rounded-full !bg-white" />
                    </RadioGroup.Item>
                    <span>Đăng theo cài đặt riêng</span>
                  </label>
                </RadioGroup.Root>

                <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between gap-2 text-sm text-slate-700">
                    <label htmlFor="max-groups-input" className="shrink-0">
                      Mỗi Page đăng tối đa từ
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="max-groups-input"
                        type="number"
                        min={1}
                        max={100}
                        value={maxGroupsPerPage}
                        onChange={(e) => setMaxGroupsPerPage(Math.max(1, Number(e.target.value) || 1))}
                        className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1 text-center text-sm font-semibold text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none"
                      />
                      <span className="w-14 text-slate-600">Nhóm</span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-sm text-slate-700">
                      <label htmlFor="posts-per-group-input" className="shrink-0">
                        Mỗi nhóm đăng tổng số
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="posts-per-group-input"
                          type="number"
                          min={1}
                          max={groupCooldownHours > 0 ? 1 : 10}
                          disabled={groupCooldownHours > 0}
                          value={groupCooldownHours > 0 ? 1 : postsPerGroup}
                          onChange={(e) => setPostsPerGroup(Math.max(1, Number(e.target.value) || 1))}
                          className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1 text-center text-sm font-semibold text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                        />
                        <span className="w-14 text-slate-600">Bài viết</span>
                      </div>
                    </div>
                    {groupCooldownHours > 0 && (
                      <p className="text-[11px] text-slate-500">
                        Khóa ở 1 bài/nhóm khi đang bật Nghỉ cùng nhóm ({groupCooldownHours}h) để tránh đăng lặp.
                      </p>
                    )}
                  </div>
                </div>

                {/* Content Selector + Spintax Preview */}
                <div className="space-y-2.5 border-t border-slate-100 pt-3">
                  <div>
                    <label htmlFor="post-tpl-select" className="block text-xs font-semibold text-slate-700">
                      Chọn mẫu nội dung từ Kho bài viết
                    </label>
                    <select
                      id="post-tpl-select"
                      value={selectedTemplateId}
                      onChange={(e) => setSelectedTemplateId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="">-- Nhập nội dung trực tiếp bên dưới --</option>
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          [{t.categoryTag}] {t.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="inline-post-content" className="block text-xs font-medium text-slate-600">
                      Hoặc nhập nhanh nội dung tùy chỉnh (Spintax {'{A|B}'})
                    </label>
                    <textarea
                      id="inline-post-content"
                      rows={2}
                      value={inlineContent}
                      onChange={(e) => setInlineContent(e.target.value)}
                      placeholder="Để trống nếu dùng mẫu nội dung đã chọn ở trên..."
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  {spintaxPreview && (
                    <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-blue-900 tabular-nums">
                          Xem trước Spintax ({spintaxVariations} biến thể)
                        </span>
                        <button
                          type="button"
                          onClick={() => setPreviewSeed((s) => s + 1)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                        >
                          <RefreshCw className="size-3" />
                          Đổi biến thể
                        </button>
                      </div>
                      <p className="mt-1 whitespace-pre-line text-xs text-slate-700 line-clamp-3">
                        {spintaxPreview}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* SafeGuard Anti-Lock Protection Card (S1-S5) */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <button
              type="button"
              onClick={() => setSafetyOpen((o) => !o)}
              className="flex w-full items-center justify-between border-b border-emerald-100 bg-emerald-50/80 px-4 py-3 text-left"
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-emerald-950">
                <ShieldCheck className="size-4 text-emerald-600" />
                <span>Bảo vệ tài khoản (SafeGuard)</span>
              </span>
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums',
                    riskAssessment.level === 'safe'
                      ? 'bg-emerald-600 text-white'
                      : riskAssessment.level === 'caution'
                        ? 'bg-amber-500 text-white'
                        : 'bg-red-600 text-white'
                  )}
                >
                  {riskAssessment.score}/100
                </span>
                {safetyOpen ? (
                  <ChevronUp className="size-4 text-emerald-700" />
                ) : (
                  <ChevronDown className="size-4 text-emerald-700" />
                )}
              </span>
            </button>

            {safetyOpen && (
              <div className="space-y-3 p-4 text-xs">
                {/* Preset Quick Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={applySafePreset}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    <ShieldCheck className="size-3.5" />
                    <span>An toàn chuẩn</span>
                  </button>
                  <button
                    type="button"
                    onClick={applyFastSandboxPreset}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Zap className="size-3.5 text-amber-500" />
                    <span>Test nhanh</span>
                  </button>
                </div>

                {/* Risk Warnings */}
                {riskAssessment.warnings.length > 0 ? (
                  <div
                    className={cn(
                      'space-y-1 rounded-lg border p-2.5',
                      riskAssessment.level === 'danger'
                        ? 'border-red-200 bg-red-50 text-red-800'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                    )}
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="size-3.5 shrink-0" />
                      <span>Cảnh báo an toàn trước khi chạy</span>
                    </div>
                    <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
                      {riskAssessment.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 font-medium text-emerald-800">
                    <ShieldCheck className="size-4 shrink-0" />
                    <span>Cấu hình đạt chuẩn giãn cách, chống trùng và giới hạn ngày an toàn.</span>
                  </div>
                )}

                {/* Controls */}
                <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-700">Giãn cách ngẫu nhiên (giây)</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="delay-min-input"
                        aria-label="Giãn cách tối thiểu (giây)"
                        type="number"
                        min={1}
                        max={300}
                        value={delayMinSeconds}
                        onChange={(e) => {
                          const v = Math.max(1, Number(e.target.value) || 1);
                          setDelayMinSeconds(v);
                          if (delayMaxSeconds < v) setDelayMaxSeconds(v);
                        }}
                        className="w-14 rounded border border-slate-300 bg-white px-1.5 py-1 text-center font-semibold tabular-nums"
                      />
                      <span className="text-slate-400">–</span>
                      <input
                        id="delay-max-input"
                        aria-label="Giãn cách tối đa (giây)"
                        type="number"
                        min={delayMinSeconds}
                        max={300}
                        value={delayMaxSeconds}
                        onChange={(e) =>
                          setDelayMaxSeconds(Math.max(delayMinSeconds, Number(e.target.value) || delayMinSeconds))
                        }
                        className="w-14 rounded border border-slate-300 bg-white px-1.5 py-1 text-center font-semibold tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-700">Nghỉ theo đợt (bài / giây)</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        aria-label="Số bài mỗi đợt"
                        type="number"
                        min={0}
                        max={50}
                        value={batchSize}
                        onChange={(e) => setBatchSize(Math.max(0, Number(e.target.value) || 0))}
                        className="w-14 rounded border border-slate-300 bg-white px-1.5 py-1 text-center font-semibold tabular-nums"
                      />
                      <span className="text-slate-400">/</span>
                      <input
                        aria-label="Thời gian nghỉ mỗi đợt (giây)"
                        type="number"
                        min={0}
                        max={1800}
                        value={batchCooldownSeconds}
                        onChange={(e) => setBatchCooldownSeconds(Math.max(0, Number(e.target.value) || 0))}
                        className="w-14 rounded border border-slate-300 bg-white px-1.5 py-1 text-center font-semibold tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="daily-cap-input" className="text-slate-700">
                      Trần tối đa / Page / ngày
                    </label>
                    <input
                      id="daily-cap-input"
                      type="number"
                      min={1}
                      max={100}
                      value={maxPostsPerPagePerDay}
                      onChange={(e) => setMaxPostsPerPagePerDay(Math.max(1, Number(e.target.value) || 1))}
                      className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-center font-semibold tabular-nums"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-700">Chống trùng / Nghỉ nhóm (giờ)</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        aria-label="Cửa sổ chống trùng nội dung (giờ)"
                        type="number"
                        min={0}
                        max={168}
                        value={dedupeWindowHours}
                        onChange={(e) => setDedupeWindowHours(Math.max(0, Number(e.target.value) || 0))}
                        className="w-14 rounded border border-slate-300 bg-white px-1.5 py-1 text-center font-semibold tabular-nums"
                      />
                      <span className="text-slate-400">/</span>
                      <input
                        aria-label="Giãn cách cùng nhóm (giờ)"
                        type="number"
                        min={0}
                        max={168}
                        value={groupCooldownHours}
                        onChange={(e) => setGroupCooldownHours(Math.max(0, Number(e.target.value) || 0))}
                        className="w-14 rounded border border-slate-300 bg-white px-1.5 py-1 text-center font-semibold tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="max-err-input" className="text-slate-700">
                      Ngắt khẩn cấp sau (lỗi liên tiếp)
                    </label>
                    <input
                      id="max-err-input"
                      type="number"
                      min={1}
                      max={10}
                      value={maxConsecutiveErrors}
                      onChange={(e) => setMaxConsecutiveErrors(Math.max(1, Number(e.target.value) || 1))}
                      className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-center font-semibold tabular-nums"
                    />
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 pt-1 text-slate-700">
                    <AppCheckbox
                      checked={requireUniqueSpintax}
                      onCheckedChange={setRequireUniqueSpintax}
                      ariaLabel="Bỏ qua nếu nội dung bị trùng trong cửa sổ chống trùng"
                    />
                    <span>Tự bỏ qua nếu trùng nội dung (chống Lỗi 368)</span>
                  </label>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right: Page Selection & Start/Stop Table */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-7 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
            <div className="flex items-center gap-3">
              <StartStopButton
                running={Boolean(activePostJob)}
                onStart={handleStartPosting}
                onStop={handleStopPosting}
              />
              <span className="text-sm text-slate-600 tabular-nums">
                Đã chọn: <strong className="text-blue-600">{selectedPageIds.length}</strong> /{' '}
                {pages.length} Page
              </span>
            </div>

            <div className="flex items-center gap-2">
              {activePostJob && (
                <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 tabular-nums">
                  Đang chạy: {activePostJob.processed}/{activePostJob.total}
                </span>
              )}
              <button
                type="button"
                onClick={handleExportReport}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Upload className="size-3.5 text-slate-500" />
                <span>Xuất báo cáo</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-700">
                  <th className="w-9 px-3 py-3">
                    <AppCheckbox
                      checked={allPagesSelected ? true : somePagesSelected ? 'indeterminate' : false}
                      onCheckedChange={(val) =>
                        setSelectedPageIds(val ? pages.map((p) => p.id) : [])
                      }
                      ariaLabel="Chọn tất cả Page để đăng nhóm"
                    />
                  </th>
                  <th className="px-2.5 py-3">ID Page / UID</th>
                  <th className="px-2.5 py-3">Tên Page</th>
                  <th className="px-2.5 py-3 text-right">Nhóm</th>
                  <th className="px-2.5 py-3 text-center">24h qua</th>
                  <th className="px-2.5 py-3">Tiến trình</th>
                  <th className="px-3 py-3">Kết quả</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pages.map((pg) => {
                  const checked = selectedPageIds.includes(pg.id);
                  const runtime = pagePostStatuses[pg.id];
                  const postsToday = pg.postsToday ?? 0;
                  const atCap = postsToday >= maxPostsPerPagePerDay;
                  return (
                    <tr
                      key={pg.id}
                      className={cn(
                        'transition-colors duration-100',
                        checked ? 'bg-blue-50/50' : 'hover:bg-slate-50'
                      )}
                    >
                      <td className="px-3 py-2.5">
                        <AppCheckbox
                          checked={checked}
                          onCheckedChange={(val) =>
                            setSelectedPageIds((prev) =>
                              val ? [...prev, pg.id] : prev.filter((id) => id !== pg.id)
                            )
                          }
                          ariaLabel={`Chọn Page ${pg.name} để đăng nhóm`}
                        />
                      </td>
                      <td className="px-2.5 py-2.5 font-mono text-xs tabular-nums">
                        <div className="font-medium text-slate-800">{pg.pageId}</div>
                        <div className="text-[11px] text-slate-400">UID: {pg.accountUid}</div>
                      </td>
                      <td className="px-2.5 py-2.5 font-medium text-slate-900">
                        <span className="block max-w-44 truncate" title={pg.name}>
                          {pg.name}
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-xs font-semibold text-slate-700 tabular-nums">
                        {pg.groupCount}
                      </td>
                      <td className="px-2.5 py-2.5 text-center text-xs tabular-nums">
                        <span
                          className={cn(
                            'inline-flex rounded-full px-2 py-0.5 font-semibold',
                            atCap
                              ? 'bg-red-50 text-red-700'
                              : postsToday >= Math.ceil(maxPostsPerPagePerDay * 0.7)
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-slate-100 text-slate-700'
                          )}
                        >
                          {postsToday}/{maxPostsPerPagePerDay}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-xs text-slate-600 tabular-nums">
                        {runtime ? runtime.progress : '-'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                        {runtime ? (
                          <span
                            className={cn(
                              'inline-flex rounded-full px-2 py-0.5 font-medium',
                              runtime.done >= runtime.target && runtime.target > 0
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-blue-50 text-blue-700'
                            )}
                          >
                            {runtime.result}
                          </span>
                        ) : (
                          <span className="text-slate-400">Chờ chạy</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Bottom Card: Live Post Execution Logs */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Nhật ký đăng bài vào nhóm</h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 tabular-nums">
              {postLogs.length} bản ghi
            </span>
          </div>

          {postLogs.length > 0 && (
            <button
              type="button"
              onClick={() => setClearLogsOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
            >
              <Trash2 className="size-3.5" />
              <span>Xóa nhật ký</span>
            </button>
          )}
        </div>

        <div className="max-h-72 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600">
              <tr className="border-b border-slate-200">
                <th className="px-4 py-2.5 font-semibold">Thời gian</th>
                <th className="px-3 py-2.5 font-semibold">Tên Page</th>
                <th className="px-3 py-2.5 font-semibold">Tên Nhóm</th>
                <th className="px-3 py-2.5 font-semibold">Nội dung đã đăng</th>
                <th className="px-4 py-2.5 font-semibold">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {postLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Chưa có bài đăng nào được thực thi. Hãy chọn Page, kiểm tra SafeGuard và nhấn{' '}
                    <strong>Bắt đầu</strong>.
                  </td>
                </tr>
              ) : (
                postLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-500 tabular-nums">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">{log.pageName}</td>
                    <td className="px-3 py-2.5 text-slate-700">{log.groupName}</td>
                    <td className="max-w-sm truncate px-3 py-2.5 text-slate-600" title={log.contentPreview}>
                      {log.contentPreview}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold',
                          log.status === 'success'
                            ? 'bg-emerald-50 text-emerald-700'
                            : log.status === 'pending_approval'
                              ? 'bg-amber-50 text-amber-700'
                              : log.status === 'skipped'
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-red-50 text-red-700'
                        )}
                      >
                        {log.status === 'success' && <CheckCircle2 className="size-3.5" />}
                        {log.status === 'pending_approval' && <Clock className="size-3.5" />}
                        {log.status === 'skipped' && <ShieldAlert className="size-3.5 text-amber-600" />}
                        {log.status === 'failed' && <XCircle className="size-3.5" />}
                        <span>{log.message}</span>
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmAlertDialog
        open={clearLogsOpen}
        onOpenChange={setClearLogsOpen}
        title="Xóa toàn bộ nhật ký đăng bài?"
        description="Toàn bộ lịch sử kết quả đăng nhóm sẽ bị xóa khỏi cơ sở dữ liệu cục bộ. Bạn nên xuất báo cáo CSV trước nếu cần lưu trữ."
        confirmLabel="Xóa nhật ký"
        onConfirm={handleClearLogs}
      />
    </div>
  );
}
