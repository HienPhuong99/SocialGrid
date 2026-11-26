import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Image as ImageIcon,
  Link2,
  List,
  Plus,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  CsvImportResult,
  JobRecord,
  ManagedPage,
  PostTemplate,
  ScheduledPost,
} from '@shared/types';
import { buildUtmUrl } from '@shared/utm';
import { resolveSpintax } from '@shared/spintax';
import { api } from '@/lib/api';
import { cn, formatDateTime } from '@/lib/utils';
import { AppCheckbox, AppDialog, ConfirmAlertDialog } from './ui/Primitives';

interface ScheduleCalendarViewProps {
  pages: ManagedPage[];
  templates: PostTemplate[];
  scheduledPosts: ScheduledPost[];
  activeScheduleJob: JobRecord | null;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function getLocalDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export function ScheduleCalendarView({
  pages,
  templates,
  scheduledPosts,
  activeScheduleJob,
  onRefresh,
  onNotify,
}: ScheduleCalendarViewProps) {
  const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month');
  const [filterPageId, setFilterPageId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [currentMonthDate, setCurrentMonthDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  // Create modal state (N1 + N3)
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState<string>('');
  const [content, setContent] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [rawLinkUrl, setRawLinkUrl] = useState('');
  const [utmOpen, setUtmOpen] = useState(true);
  const [utmSource, setUtmSource] = useState('facebook');
  const [utmMedium, setUtmMedium] = useState('page');
  const [utmCampaign, setUtmCampaign] = useState('');
  const [utmContent, setUtmContent] = useState('');
  const [publishNow, setPublishNow] = useState(false);
  const [scheduledLocal, setScheduledLocal] = useState<string>(() =>
    toDatetimeLocalValue(new Date(Date.now() + 2 * 3600_000))
  );
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  // CSV bulk import modal state (N2)
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvDefaultPageId, setCsvDefaultPageId] = useState<string>('');
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvResult, setCsvResult] = useState<CsvImportResult | null>(null);
  const [csvError, setCsvError] = useState('');

  // Confirmations
  const [cancelTarget, setCancelTarget] = useState<ScheduledPost | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScheduledPost | null>(null);
  const [inspectPost, setInspectPost] = useState<ScheduledPost | null>(null);

  const finalLinkUrl = useMemo(() => {
    if (!rawLinkUrl.trim()) return '';
    return buildUtmUrl(rawLinkUrl, {
      source: utmSource,
      medium: utmMedium,
      campaign: utmCampaign,
      content: utmContent,
    });
  }, [rawLinkUrl, utmSource, utmMedium, utmCampaign, utmContent]);

  const filteredPosts = useMemo(() => {
    return scheduledPosts.filter((p) => {
      const pageOk = filterPageId === 'all' || p.pageDbId === filterPageId;
      const statusOk = filterStatus === 'all' || p.status === filterStatus;
      return pageOk && statusOk;
    });
  }, [scheduledPosts, filterPageId, filterStatus]);

  const postsByDay = useMemo(() => {
    const map = new Map<string, ScheduledPost[]>();
    for (const post of filteredPosts) {
      const key = getLocalDateKey(post.scheduledAt);
      const list = map.get(key) ?? [];
      list.push(post);
      map.set(key, list);
    }
    return map;
  }, [filteredPosts]);

  // Build Month Grid cells (Monday-first)
  const calendarCells = useMemo(() => {
    const year = currentMonthDate.getFullYear();
    const month = currentMonthDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Mon=0 .. Sun=6
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    const cells: Array<{ date: Date; key: string; inMonth: boolean }> = [];
    for (let i = 0; i < totalCells; i += 1) {
      const d = new Date(year, month, 1 - startOffset + i);
      const pad = (n: number) => String(n).padStart(2, '0');
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      cells.push({ date: d, key, inMonth: d.getMonth() === month });
    }
    return cells;
  }, [currentMonthDate]);

  const todayKey = useMemo(() => getLocalDateKey(new Date().toISOString()), []);

  const openCreateModal = (prefillDate?: Date) => {
    setSelectedPageIds(pages[0] ? [pages[0].id] : []);
    setTemplateId('');
    setContent('');
    setMediaUrl('');
    setRawLinkUrl('');
    setUtmSource('facebook');
    setUtmMedium('page');
    setUtmCampaign('');
    setUtmContent('');
    setPublishNow(false);
    setCreateError('');

    if (prefillDate) {
      const target = new Date(
        prefillDate.getFullYear(),
        prefillDate.getMonth(),
        prefillDate.getDate(),
        9,
        30
      );
      if (target.getTime() < Date.now() + 15 * 60_000) {
        setScheduledLocal(toDatetimeLocalValue(new Date(Date.now() + 60 * 60_000)));
      } else {
        setScheduledLocal(toDatetimeLocalValue(target));
      }
    } else {
      setScheduledLocal(toDatetimeLocalValue(new Date(Date.now() + 2 * 3600_000)));
    }

    setCreateOpen(true);
  };

  const handleTemplateSelect = (id: string) => {
    setTemplateId(id);
    const tpl = templates.find((t) => t.id === id);
    if (tpl) {
      setContent(tpl.content);
      if (tpl.linkUrl) setRawLinkUrl(tpl.linkUrl);
      if (tpl.mediaUrl) setMediaUrl(tpl.mediaUrl);
    }
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedPageIds.length === 0) {
      setCreateError('Vui lòng chọn ít nhất 1 Page');
      return;
    }
    if (!content.trim()) {
      setCreateError('Nội dung bài viết không được để trống');
      return;
    }

    setCreating(true);
    setCreateError('');
    try {
      const scheduledAtIso = publishNow
        ? new Date().toISOString()
        : new Date(scheduledLocal).toISOString();

      const res = await api.createScheduledPost({
        pageDbIds: selectedPageIds,
        templateId: templateId || null,
        content: content.trim(),
        mediaUrl: mediaUrl.trim(),
        linkUrl: finalLinkUrl,
        scheduledAt: scheduledAtIso,
        publishNow,
      });

      setCreateOpen(false);
      await onRefresh();
      if (res.errors.length > 0) {
        onNotify(
          `Đã tạo ${res.items.length} bài, ${res.errors.length} Page bị bỏ qua (${res.errors[0]?.error})`,
          'info'
        );
      } else {
        onNotify(
          publishNow
            ? `Đã đăng ngay ${res.items.length} bài lên Page`
            : `Đã lên lịch ${res.items.length} bài thành công`,
          'success'
        );
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Không thể lên lịch bài viết');
    } finally {
      setCreating(false);
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result ?? ''));
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvText.trim()) {
      setCsvError('Vui lòng tải file .csv hoặc dán nội dung CSV');
      return;
    }
    setCsvImporting(true);
    setCsvError('');
    setCsvResult(null);
    try {
      const res = await api.importScheduledPostsCsv({
        csvText,
        defaultPageDbId: csvDefaultPageId || undefined,
      });
      setCsvResult(res);
      await onRefresh();
      onNotify(
        `Nhập CSV xong: ${res.createdCount} bài đã tạo${
          res.queuedCount > 0 ? `, ${res.queuedCount} bài đang lên lịch Graph API` : ''
        }`,
        res.errors.length > 0 ? 'info' : 'success'
      );
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Nhập CSV thất bại');
    } finally {
      setCsvImporting(false);
    }
  };

  const handlePublishNow = async (post: ScheduledPost) => {
    try {
      await api.publishScheduledPostNow(post.id);
      setInspectPost(null);
      await onRefresh();
      onNotify(`Đã đăng ngay bài lên Page "${post.pageName}"`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Đăng ngay thất bại', 'error');
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    try {
      await api.cancelScheduledPost(cancelTarget.id);
      setCancelTarget(null);
      setInspectPost(null);
      await onRefresh();
      onNotify('Đã hủy lịch bài viết', 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Hủy lịch thất bại', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteScheduledPost(deleteTarget.id);
      setDeleteTarget(null);
      setInspectPost(null);
      await onRefresh();
      onNotify('Đã xóa bài viết khỏi lịch', 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Xóa thất bại', 'error');
    }
  };

  const handleStopBulkJob = async () => {
    if (!activeScheduleJob) return;
    await api.stopJob(activeScheduleJob.id);
    onNotify('Đang dừng job lên lịch hàng loạt...', 'info');
  };

  const statusBadge = (status: ScheduledPost['status']) => {
    if (status === 'published')
      return { label: 'Đã đăng', cls: 'bg-emerald-50 text-emerald-700', icon: CheckCircle2 };
    if (status === 'scheduled')
      return { label: 'Đã lên lịch', cls: 'bg-blue-50 text-blue-700', icon: Clock };
    if (status === 'failed')
      return { label: 'Lỗi', cls: 'bg-red-50 text-red-700', icon: XCircle };
    return { label: 'Đã hủy', cls: 'bg-slate-100 text-slate-600', icon: AlertCircle };
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors',
                viewMode === 'month'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <CalendarIcon className="size-3.5" />
              <span>Lịch tháng</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('agenda')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors',
                viewMode === 'agenda'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <List className="size-3.5" />
              <span>Danh sách ({filteredPosts.length})</span>
            </button>
          </div>

          <select
            aria-label="Lọc lịch theo Page"
            value={filterPageId}
            onChange={(e) => setFilterPageId(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">Tất cả Page</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc lịch theo trạng thái"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="scheduled">Đã lên lịch</option>
            <option value="published">Đã đăng</option>
            <option value="failed">Lỗi</option>
            <option value="cancelled">Đã hủy</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.open('/api/scheduled-posts/csv-template', '_blank', 'noopener')}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="size-3.5 text-slate-500" />
            <span>Tải CSV mẫu</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCsvResult(null);
              setCsvError('');
              setCsvOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-medium text-blue-700 hover:bg-blue-100"
          >
            <FileSpreadsheet className="size-3.5" />
            <span>Nhập CSV hàng loạt</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="size-4" />
            <span>Lên lịch bài mới</span>
          </button>
        </div>
      </section>

      {/* Active Bulk Schedule Job Banner (C8) */}
      {activeScheduleJob && (
        <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900">
          <span className="font-medium tabular-nums">
            Đang lên lịch hàng loạt (Graph API): {activeScheduleJob.processed}/{activeScheduleJob.total} bài
            (Thành công: {activeScheduleJob.succeeded}, Lỗi: {activeScheduleJob.failed})
          </span>
          <button
            type="button"
            onClick={handleStopBulkJob}
            className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700"
          >
            Dừng lại
          </button>
        </div>
      )}

      {/* MONTH GRID VIEW (C10) */}
      {viewMode === 'month' ? (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Tháng trước"
                onClick={() =>
                  setCurrentMonthDate(
                    (d) => new Date(d.getFullYear(), d.getMonth() - 1, 1)
                  )
                }
                className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                <ChevronLeft className="size-4" />
              </button>
              <h2 className="min-w-36 text-center text-sm font-semibold text-slate-900 tabular-nums">
                Tháng {currentMonthDate.getMonth() + 1} / {currentMonthDate.getFullYear()}
              </h2>
              <button
                type="button"
                aria-label="Tháng sau"
                onClick={() =>
                  setCurrentMonthDate(
                    (d) => new Date(d.getFullYear(), d.getMonth() + 1, 1)
                  )
                }
                className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                <ChevronRight className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setCurrentMonthDate(new Date(now.getFullYear(), now.getMonth(), 1));
                }}
                className="ml-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Hôm nay
              </button>
            </div>

            <div className="hidden items-center gap-3 text-xs text-slate-500 sm:flex">
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full bg-blue-500" /> Đã lên lịch
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full bg-emerald-500" /> Đã đăng
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full bg-red-500" /> Lỗi
              </span>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-600">
            {WEEKDAYS.map((day) => (
              <div key={day} className="py-2">
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-slate-200">
            {calendarCells.map((cell) => {
              const items = postsByDay.get(cell.key) ?? [];
              const isToday = cell.key === todayKey;
              return (
                <div
                  key={cell.key}
                  className={cn(
                    'group flex min-h-28 flex-col p-1.5',
                    !cell.inMonth && 'bg-slate-50/70 text-slate-400'
                  )}
                >
                  <div className="flex items-center justify-between px-1">
                    <span
                      className={cn(
                        'inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                        isToday ? 'bg-blue-600 text-white' : 'text-slate-700'
                      )}
                    >
                      {cell.date.getDate()}
                    </span>
                    <button
                      type="button"
                      aria-label={`Lên lịch bài ngày ${cell.key}`}
                      onClick={() => openCreateModal(cell.date)}
                      className="inline-flex size-5 items-center justify-center rounded text-slate-400 opacity-0 hover:bg-blue-50 hover:text-blue-600 group-hover:opacity-100"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>

                  <div className="mt-1 flex-1 space-y-1">
                    {items.slice(0, 3).map((post) => {
                      const d = new Date(post.scheduledAt);
                      const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(
                        d.getMinutes()
                      ).padStart(2, '0')}`;
                      return (
                        <button
                          key={post.id}
                          type="button"
                          onClick={() => setInspectPost(post)}
                          className={cn(
                            'block w-full truncate rounded px-1.5 py-1 text-left text-[11px] font-medium transition-colors',
                            post.status === 'published'
                              ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : post.status === 'scheduled'
                                ? 'bg-blue-50 text-blue-800 hover:bg-blue-100'
                                : post.status === 'failed'
                                  ? 'bg-red-50 text-red-800 hover:bg-red-100'
                                  : 'bg-slate-100 text-slate-500 line-through'
                          )}
                        >
                          <span className="font-semibold tabular-nums">{hhmm}</span> {post.pageName}
                        </button>
                      );
                    })}
                    {items.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setViewMode('agenda')}
                        className="w-full px-1 text-left text-[11px] font-medium text-blue-600 hover:underline tabular-nums"
                      >
                        +{items.length - 3} bài khác
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        /* AGENDA / LIST VIEW (C10) */
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-3 font-semibold">Giờ hẹn</th>
                  <th className="px-3 py-3 font-semibold">Page</th>
                  <th className="px-3 py-3 font-semibold">Nội dung &amp; Link UTM</th>
                  <th className="px-3 py-3 font-semibold">Trạng thái</th>
                  <th className="px-4 py-3 text-right font-semibold">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPosts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-sm text-slate-500">
                      Chưa có bài viết nào trong lịch. Bấm <strong>Lên lịch bài mới</strong> hoặc{' '}
                      <strong>Nhập CSV hàng loạt</strong> để bắt đầu.
                    </td>
                  </tr>
                ) : (
                  filteredPosts.map((post) => {
                    const badge = statusBadge(post.status);
                    const BadgeIcon = badge.icon;
                    return (
                      <tr key={post.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-700 tabular-nums">
                          {formatDateTime(post.scheduledAt)}
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-slate-900">{post.pageName}</div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {post.fbPageId} • {post.accountMode === 'graph_api' ? 'Graph API' : 'Sandbox'}
                          </div>
                        </td>
                        <td className="max-w-md px-3 py-3">
                          <p className="line-clamp-2 text-slate-800">{post.content}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            {post.linkUrl && (
                              <span className="inline-flex max-w-xs items-center gap-1 truncate rounded bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-700">
                                <Link2 className="size-3 shrink-0" />
                                <span className="truncate">{post.linkUrl}</span>
                              </span>
                            )}
                            {post.mediaUrl && (
                              <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                                <ImageIcon className="size-3" /> Có ảnh
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold',
                              badge.cls
                            )}
                          >
                            <BadgeIcon className="size-3.5" />
                            <span>{badge.label}</span>
                          </span>
                          {post.errorMessage && (
                            <p className="mt-1 max-w-44 truncate text-[11px] text-red-600" title={post.errorMessage}>
                              {post.errorMessage}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {post.status === 'scheduled' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handlePublishNow(post)}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  <Send className="size-3" />
                                  <span>Đăng ngay</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCancelTarget(post)}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                                >
                                  Hủy
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              aria-label="Xóa bài khỏi lịch"
                              onClick={() => setDeleteTarget(post)}
                              className="inline-flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* CREATE SCHEDULED POST MODAL (N1 + N3 UTM Builder) */}
      <AppDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Lên lịch đăng bài lên Page"
        description="Hỗ trợ Meta Pages API (published=false + scheduled_publish_time từ +11 phút đến 30 ngày) và Sandbox."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSubmitCreate} className="max-h-[75dvh] space-y-4 overflow-y-auto pr-1">
          {/* Page multi-selector */}
          <div>
            <span className="block text-xs font-semibold text-slate-700">
              Chọn Page đích <span className="text-red-500">*</span>
            </span>
            <div className="mt-1.5 grid max-h-28 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/70 p-2 sm:grid-cols-2">
              {pages.map((pg) => {
                const checked = selectedPageIds.includes(pg.id);
                return (
                  <label
                    key={pg.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-white"
                  >
                    <AppCheckbox
                      checked={checked}
                      onCheckedChange={(v) =>
                        setSelectedPageIds((prev) =>
                          v ? [...prev, pg.id] : prev.filter((id) => id !== pg.id)
                        )
                      }
                      ariaLabel={`Chọn Page ${pg.name}`}
                    />
                    <span className="truncate font-medium text-slate-800">{pg.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Template picker + Content */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sp-tpl" className="block text-xs font-semibold text-slate-700">
                Điền nhanh từ Kho nội dung
              </label>
              <select
                id="sp-tpl"
                value={templateId}
                onChange={(e) => handleTemplateSelect(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
              >
                <option value="">-- Tự soạn nội dung --</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.categoryTag}] {t.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sp-media" className="block text-xs font-semibold text-slate-700">
                URL hình ảnh (tùy chọn — dùng /photos)
              </label>
              <input
                id="sp-media"
                type="url"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sp-content" className="block text-xs font-semibold text-slate-700">
              Nội dung bài viết (hỗ trợ Spintax {'{A|B}'}) <span className="text-red-500">*</span>
            </label>
            <textarea
              id="sp-content"
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Nhập nội dung bài đăng lên Page..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            {content.includes('{') && (
              <p className="mt-1 text-[11px] text-blue-700">
                Xem trước: {resolveSpintax(content).slice(0, 120)}
              </p>
            )}
          </div>

          {/* N3: Link + UTM Builder */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <label htmlFor="sp-link" className="text-xs font-semibold text-slate-800">
                Đường dẫn đính kèm &amp; UTM Builder (N3)
              </label>
              <button
                type="button"
                onClick={() => setUtmOpen((v) => !v)}
                className="text-[11px] font-medium text-blue-600 hover:underline"
              >
                {utmOpen ? 'Ẩn tham số UTM' : 'Mở UTM Builder'}
              </button>
            </div>
            <input
              id="sp-link"
              type="url"
              value={rawLinkUrl}
              onChange={(e) => setRawLinkUrl(e.target.value)}
              placeholder="https://example.com/san-pham"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            />
            {utmOpen && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <input
                  type="text"
                  value={utmSource}
                  onChange={(e) => setUtmSource(e.target.value)}
                  placeholder="utm_source"
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                />
                <input
                  type="text"
                  value={utmMedium}
                  onChange={(e) => setUtmMedium(e.target.value)}
                  placeholder="utm_medium"
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                />
                <input
                  type="text"
                  value={utmCampaign}
                  onChange={(e) => setUtmCampaign(e.target.value)}
                  placeholder="utm_campaign"
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                />
                <input
                  type="text"
                  value={utmContent}
                  onChange={(e) => setUtmContent(e.target.value)}
                  placeholder="utm_content"
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                />
              </div>
            )}
            {finalLinkUrl && (
              <div className="flex items-center gap-1.5 rounded bg-blue-50 px-2.5 py-1.5 text-[11px] text-blue-800">
                <ExternalLink className="size-3 shrink-0" />
                <span className="truncate font-mono">{finalLinkUrl}</span>
              </div>
            )}
          </div>

          {/* Schedule DateTime (C6) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
              <AppCheckbox
                checked={publishNow}
                onCheckedChange={setPublishNow}
                ariaLabel="Đăng ngay lập tức"
              />
              <span>Đăng ngay (bỏ qua hẹn giờ)</span>
            </label>

            {!publishNow && (
              <div className="flex flex-col items-end">
                <input
                  id="sp-datetime"
                  aria-label="Thời gian hẹn đăng"
                  type="datetime-local"
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none"
                />
                <span className="mt-1 text-[11px] text-slate-500">
                  Hợp lệ: từ +11 phút đến tối đa +30 ngày
                </span>
              </div>
            )}
          </div>

          {createError && <p className="text-xs font-medium text-red-600">{createError}</p>}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {creating ? 'Đang lưu...' : publishNow ? 'Đăng ngay' : 'Lên lịch'}
            </button>
          </div>
        </form>
      </AppDialog>

      {/* BULK CSV IMPORT MODAL (N2 / C7-C8) */}
      <AppDialog
        open={csvOpen}
        onOpenChange={setCsvOpen}
        title="Nhập bài hàng loạt từ CSV (tối đa 500 dòng)"
        description="Tự nhận dấu phẩy (,) hoặc chấm phẩy (;) từ Excel VN, hỗ trợ DD/MM/YYYY HH:mm và YYYY-MM-DD HH:mm."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleImportCsv} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFileUpload}
              className="text-xs text-slate-600 file:mr-2 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-50"
            />
            <select
              aria-label="Page mặc định nếu cột page_id trống"
              value={csvDefaultPageId}
              onChange={(e) => setCsvDefaultPageId(e.target.value)}
              className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs"
            >
              <option value="">-- Page mặc định (tùy chọn) --</option>
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={
              'page_id,scheduled_at,content,link_url,media_url,utm_source,utm_medium,utm_campaign\n61576759921317,28/11/2026 09:30,"Nội dung bài đăng mẫu",https://socialgrid.local/demo,,facebook,page,csv_q4'
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none"
          />

          {csvError && <p className="text-xs font-medium text-red-600">{csvError}</p>}

          {csvResult && (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="flex flex-wrap gap-4 font-semibold tabular-nums">
                <span>Tổng dòng: {csvResult.totalRows}</span>
                <span className="text-emerald-700">Đã tạo: {csvResult.createdCount}</span>
                {csvResult.queuedCount > 0 && (
                  <span className="text-blue-700">Đang chạy Graph API: {csvResult.queuedCount}</span>
                )}
                <span className="text-red-600">Lỗi: {csvResult.errors.length}</span>
              </div>
              {csvResult.errors.length > 0 && (
                <div className="max-h-32 overflow-y-auto rounded border border-red-200 bg-red-50 p-2 text-[11px] text-red-800">
                  {csvResult.errors.map((err, i) => (
                    <div key={i}>
                      <strong>Dòng {err.rowNumber}:</strong> {err.error}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setCsvOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={csvImporting}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {csvImporting ? 'Đang nhập...' : 'Nhập lịch từ CSV'}
            </button>
          </div>
        </form>
      </AppDialog>

      {/* INSPECT POST DETAIL MODAL */}
      <AppDialog
        open={Boolean(inspectPost)}
        onOpenChange={(o) => !o && setInspectPost(null)}
        title={inspectPost ? `Chi tiết bài lên lịch — ${inspectPost.pageName}` : 'Chi tiết'}
        maxWidthClass="max-w-lg"
      >
        {inspectPost && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between text-slate-600 tabular-nums">
              <span>Giờ hẹn: {formatDateTime(inspectPost.scheduledAt)}</span>
              <span className="font-semibold text-slate-900">
                {statusBadge(inspectPost.status).label}
              </span>
            </div>
            <div className="whitespace-pre-line rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
              {inspectPost.content}
            </div>
            {inspectPost.linkUrl && (
              <div className="truncate rounded bg-blue-50 px-2.5 py-1.5 font-mono text-[11px] text-blue-700">
                Link: {inspectPost.linkUrl}
              </div>
            )}
            {inspectPost.errorMessage && (
              <p className="font-medium text-red-600">{inspectPost.errorMessage}</p>
            )}
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              {inspectPost.status === 'scheduled' && (
                <>
                  <button
                    type="button"
                    onClick={() => handlePublishNow(inspectPost)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    <Send className="size-3.5" />
                    <span>Đăng ngay</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCancelTarget(inspectPost)}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    Hủy lịch
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setDeleteTarget(inspectPost)}
                className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700"
              >
                Xóa
              </button>
            </div>
          </div>
        )}
      </AppDialog>

      <ConfirmAlertDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(o) => !o && setCancelTarget(null)}
        title="Hủy lịch đăng bài này?"
        description={`Bài viết dự kiến đăng lên "${cancelTarget?.pageName ?? ''}" sẽ bị hủy (và xóa khỏi hàng đợi Meta nếu đang ở chế độ Graph API).`}
        confirmLabel="Hủy lịch"
        onConfirm={handleConfirmCancel}
      />

      <ConfirmAlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Xóa bản ghi khỏi lịch?"
        description="Bản ghi này sẽ bị xóa vĩnh viễn khỏi cơ sở dữ liệu cục bộ."
        confirmLabel="Xóa"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
