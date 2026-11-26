import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Contrast,
  FileText,
  FolderKanban,
  LayoutGrid,
  Menu,
  Moon,
  SearchCheck,
  Send,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  TrendingUp,
  Users,
} from 'lucide-react';
import type {
  Account,
  AppSettings,
  Category,
  JobRecord,
  ManagedPage,
  PageGroup,
  PagePostRuntimeStatus,
  PostLog,
  PostTemplate,
  ScheduledPost,
} from '@shared/types';
import { api, subscribeJobStream } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ActionToastStack, type ToastItem } from '@/components/ui/Primitives';
import { Step1Categories } from '@/components/Step1Categories';
import { Step2ScanPages } from '@/components/Step2ScanPages';
import { Step3ScanGroups } from '@/components/Step3ScanGroups';
import { Step4PostGroups } from '@/components/Step4PostGroups';
import { ContentLibraryView } from '@/components/ContentLibraryView';
import { SettingsView } from '@/components/SettingsView';
import { ScheduleCalendarView } from '@/components/ScheduleCalendarView';
import { AnalyticsView } from '@/components/AnalyticsView';

type TabKey = 'step1' | 'step2' | 'step3' | 'step4' | 'schedule' | 'analytics' | 'templates' | 'settings';

const WORKFLOW_STEPS: Array<{
  key: 'step1' | 'step2' | 'step3' | 'step4';
  stepNumber: number;
  shortLabel: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'step1', stepNumber: 1, shortLabel: 'Danh mục', title: 'Tạo danh mục & Tài khoản', icon: FolderKanban },
  { key: 'step2', stepNumber: 2, shortLabel: 'Quét Page', title: 'Quét danh sách Page', icon: SearchCheck },
  { key: 'step3', stepNumber: 3, shortLabel: 'Quét Nhóm', title: 'Quét hội nhóm theo Page', icon: Users },
  { key: 'step4', stepNumber: 4, shortLabel: 'Đăng Nhóm', title: 'Đăng bài vào Nhóm tự động', icon: Send },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('step1');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [loading, setLoading] = useState(true);

  // Liquid Glass Theme + Glass Style (Crystal Gloss vs DoGia Frosted) + Sliders
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('sg-theme');
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [glassStyle, setGlassStyle] = useState<'glossy' | 'frosted'>(() => {
    try {
      const saved = localStorage.getItem('sg-glass-style');
      return saved === 'frosted' ? 'frosted' : 'glossy';
    } catch {
      return 'glossy';
    }
  });
  const [glassTint, setGlassTint] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('sg-tint'));
      return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.42;
    } catch {
      return 0.42;
    }
  });
  const [glossLevel, setGlossLevel] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('sg-gloss'));
      return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.85;
    } catch {
      return 0.85;
    }
  });
  const [tintMenuOpen, setTintMenuOpen] = useState(false);
  const tintPopoverRef = useRef<HTMLDivElement | null>(null);

  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [pages, setPages] = useState<ManagedPage[]>([]);
  const [groups, setGroups] = useState<PageGroup[]>([]);
  const [templates, setTemplates] = useState<PostTemplate[]>([]);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPost[]>([]);
  const [postLogs, setPostLogs] = useState<PostLog[]>([]);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [activeJobs, setActiveJobs] = useState<JobRecord[]>([]);
  const [pagePostStatuses, setPagePostStatuses] = useState<Record<string, PagePostRuntimeStatus>>({});
  const [settings, setSettings] = useState<AppSettings>({
    executionMode: 'sandbox',
    graphApiVersion: 'v21.0',
    defaultDelaySeconds: 30,
    defaultMaxPostsPerPagePerDay: 10,
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('sg-theme', theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.glass = glassStyle;
    try {
      localStorage.setItem('sg-glass-style', glassStyle);
    } catch {}
  }, [glassStyle]);

  useEffect(() => {
    document.documentElement.style.setProperty('--tint', String(glassTint));
    try {
      localStorage.setItem('sg-tint', String(glassTint));
    } catch {}
  }, [glassTint]);

  useEffect(() => {
    document.documentElement.style.setProperty('--gloss', String(glossLevel));
    try {
      localStorage.setItem('sg-gloss', String(glossLevel));
    } catch {}
  }, [glossLevel]);

  // Lightweight cursor-tracking specular glint for Crystal Gloss surfaces
  useEffect(() => {
    if (glassStyle !== 'glossy') return;
    let rafId = 0;
    const handlePointerMove = (e: PointerEvent) => {
      if (rafId) return;
      const target = e.target as HTMLElement | null;
      const card = target?.closest('.lg-surface, .lg-bar, .sg-glass-root section, .sg-glass-root article') as HTMLElement | null;
      if (!card) return;
      const clientX = e.clientX;
      const clientY = e.clientY;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const rect = card.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const x = ((clientX - rect.left) / rect.width) * 100;
        const y = ((clientY - rect.top) / rect.height) * 100;
        card.style.setProperty('--mx', `${x.toFixed(1)}%`);
        card.style.setProperty('--my', `${y.toFixed(1)}%`);
      });
    };
    document.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [glassStyle]);

  // Close glass popover on outside click or Escape
  useEffect(() => {
    if (!tintMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (tintPopoverRef.current && !tintPopoverRef.current.contains(e.target as Node)) {
        setTintMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTintMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [tintMenuOpen]);

  const notify = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [catRes, accRes, pageRes, grpRes, tplRes, schedRes, logRes, jobRes, setRes] =
        await Promise.all([
          api.getCategories(),
          api.getAccounts(),
          api.getPages(),
          api.getGroups(),
          api.getTemplates(),
          api.getScheduledPosts(),
          api.getPostLogs(100),
          api.getJobs(),
          api.getSettings(),
        ]);
      setCategories(catRes.items);
      setAccounts(accRes.items);
      setPages(pageRes.items);
      setPagePostStatuses(pageRes.postStatuses);
      setGroups(grpRes.items);
      setTemplates(tplRes.items);
      setScheduledPosts(schedRes.items);
      setPostLogs(logRes.items);
      setJobs(jobRes.items);
      setActiveJobs(jobRes.activeJobs);
      setSettings(setRes.settings);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể kết nối máy chủ SocialGrid', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  const refreshLogsOnly = useCallback(async () => {
    const [logRes, jobRes] = await Promise.all([api.getPostLogs(100), api.getJobs()]);
    setPostLogs(logRes.items);
    setJobs(jobRes.items);
    setActiveJobs(jobRes.activeJobs);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const unsubscribe = subscribeJobStream((evt) => {
      if (evt.event === 'connected') {
        setActiveJobs(evt.data.activeJobs);
        return;
      }

      if (evt.event === 'job:started') {
        setActiveJobs((prev) => [...prev.filter((j) => j.id !== evt.data.id), evt.data]);
        setJobs((prev) => [evt.data, ...prev.filter((j) => j.id !== evt.data.id)]);
        if (evt.data.type === 'post_groups') {
          setPagePostStatuses({});
        }
        return;
      }

      if (evt.event === 'job:progress') {
        const { job, pageStatus, postLog } = evt.data;
        setActiveJobs((prev) => prev.map((j) => (j.id === job.id ? job : j)));
        setJobs((prev) => prev.map((j) => (j.id === job.id ? job : j)));
        if (pageStatus) {
          setPagePostStatuses((prev) => ({ ...prev, [pageStatus.pageDbId]: pageStatus }));
        }
        if (postLog) {
          setPostLogs((prev) => [postLog, ...prev.filter((l) => l.id !== postLog.id)].slice(0, 100));
        }
        return;
      }

      if (evt.event === 'job:completed' || evt.event === 'job:stopped' || evt.event === 'job:failed') {
        const finished = evt.data;
        setActiveJobs((prev) => prev.filter((j) => j.id !== finished.id));
        setJobs((prev) => [finished, ...prev.filter((j) => j.id !== finished.id)]);
        notify(
          finished.summary,
          evt.event === 'job:completed' ? 'success' : evt.event === 'job:stopped' ? 'info' : 'error'
        );
        void loadAll();
        return;
      }

      if (evt.event === 'data:changed') {
        void loadAll();
      }
    });

    return unsubscribe;
  }, [loadAll, notify]);

  const activeCheckJob = useMemo(
    () => activeJobs.find((j) => j.type === 'check_accounts') ?? null,
    [activeJobs]
  );
  const activeScanPagesJob = useMemo(
    () => activeJobs.find((j) => j.type === 'scan_pages') ?? null,
    [activeJobs]
  );
  const activeScanMetricsJob = useMemo(
    () => activeJobs.find((j) => j.type === 'scan_page_metrics') ?? null,
    [activeJobs]
  );
  const activeScanGroupsJob = useMemo(
    () => activeJobs.find((j) => j.type === 'scan_groups') ?? null,
    [activeJobs]
  );
  const activePostJob = useMemo(
    () => activeJobs.find((j) => j.type === 'post_groups') ?? null,
    [activeJobs]
  );
  const activeScheduleJob = useMemo(
    () => activeJobs.find((j) => j.type === 'schedule_posts') ?? null,
    [activeJobs]
  );

  const upcomingScheduledCount = useMemo(
    () => scheduledPosts.filter((p) => p.status === 'scheduled').length,
    [scheduledPosts]
  );

  const currentHeading = useMemo(() => {
    const step = WORKFLOW_STEPS.find((s) => s.key === activeTab);
    if (step) return `Bước ${step.stepNumber}: ${step.title}`;
    if (activeTab === 'schedule') return 'Lịch đăng bài lên Page';
    if (activeTab === 'analytics') return 'Báo cáo xu hướng Page';
    if (activeTab === 'templates') return 'Kho nội dung bài viết';
    return 'Cài đặt hệ thống & Meta Graph API';
  }, [activeTab]);

  return (
    <div className="sg-glass-root flex h-dvh w-full gap-3 overflow-hidden p-3 text-[var(--text)]">
      {/* Floating Liquid Glass Sidebar */}
      <aside
        className={cn(
          'lg-surface flex shrink-0 flex-col overflow-hidden rounded-[28px] transition-all duration-200',
          sidebarOpen ? 'w-60' : 'w-[72px]'
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--line)] px-3.5">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-[var(--accent)] text-white shadow-sm">
              <LayoutGrid className="size-4" />
            </div>
            {sidebarOpen && (
              <div className="min-w-0">
                <span className="block truncate text-sm font-bold tracking-tight text-[var(--text)]">
                  SocialGrid
                </span>
                <span className="block truncate text-[11px] font-medium text-[var(--muted)]">
                  {glassStyle === 'glossy' ? 'Crystal Gloss · MKT Page' : 'Liquid Glass · MKT Page'}
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label="Thu gọn hoặc mở rộng thanh điều hướng"
            onClick={() => setSidebarOpen((o) => !o)}
            className="lg-btn inline-flex size-8 shrink-0 items-center justify-center text-[var(--muted)] hover:text-[var(--text)]"
          >
            <Menu className="size-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
          {sidebarOpen && (
            <p className="px-3 pb-1 pt-1 text-[11px] font-semibold uppercase text-[var(--faint)]">
              Quy trình 4 bước
            </p>
          )}
          {WORKFLOW_STEPS.map((step) => {
            const Icon = step.icon;
            const active = activeTab === step.key;
            return (
              <button
                key={step.key}
                type="button"
                onClick={() => setActiveTab(step.key)}
                title={step.title}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-sm font-medium transition-all duration-150',
                  active
                    ? 'lg-seg-active font-semibold'
                    : 'text-[var(--muted)] hover:bg-[var(--track)] hover:text-[var(--text)]'
                )}
              >
                <span
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums',
                    active
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--track)] text-[var(--muted)]'
                  )}
                >
                  {step.stepNumber}
                </span>
                {sidebarOpen && (
                  <>
                    <span className="flex-1 truncate">{step.shortLabel}</span>
                    <Icon className="size-4 shrink-0 opacity-75" />
                  </>
                )}
              </button>
            );
          })}

          <div className="my-3 border-t border-[var(--line)]" />
          {sidebarOpen && (
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase text-[var(--faint)]">
              Xuất bản &amp; Phân tích
            </p>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            title="Lịch đăng Page & Nhập CSV"
            className={cn(
              'flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-sm font-medium transition-all duration-150',
              activeTab === 'schedule'
                ? 'lg-seg-active font-semibold'
                : 'text-[var(--muted)] hover:bg-[var(--track)] hover:text-[var(--text)]'
            )}
          >
            <Calendar className="size-4 shrink-0 text-[var(--accent)]" />
            {sidebarOpen && (
              <span className="flex-1 truncate">
                Lịch đăng Page{' '}
                <span className="ml-1 text-xs text-[var(--faint)] tabular-nums">
                  ({upcomingScheduledCount})
                </span>
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            title="Báo cáo xu hướng Page"
            className={cn(
              'flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-sm font-medium transition-all duration-150',
              activeTab === 'analytics'
                ? 'lg-seg-active font-semibold'
                : 'text-[var(--muted)] hover:bg-[var(--track)] hover:text-[var(--text)]'
            )}
          >
            <TrendingUp className="size-4 shrink-0 text-[var(--ok)]" />
            {sidebarOpen && <span className="flex-1 truncate">Báo cáo xu hướng</span>}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('templates')}
            title="Kho nội dung bài viết"
            className={cn(
              'flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-sm font-medium transition-all duration-150',
              activeTab === 'templates'
                ? 'lg-seg-active font-semibold'
                : 'text-[var(--muted)] hover:bg-[var(--track)] hover:text-[var(--text)]'
            )}
          >
            <FileText className="size-4 shrink-0" />
            {sidebarOpen && (
              <span className="flex-1 truncate">
                Kho nội dung{' '}
                <span className="ml-1 text-xs text-[var(--faint)] tabular-nums">
                  ({templates.length})
                </span>
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            title="Cài đặt & Meta Graph API"
            className={cn(
              'flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-sm font-medium transition-all duration-150',
              activeTab === 'settings'
                ? 'lg-seg-active font-semibold'
                : 'text-[var(--muted)] hover:bg-[var(--track)] hover:text-[var(--text)]'
            )}
          >
            <Settings className="size-4 shrink-0" />
            {sidebarOpen && <span className="flex-1 truncate">Cài đặt &amp; API</span>}
          </button>
        </nav>

        {sidebarOpen && (
          <div className="border-t border-[var(--line)] p-3">
            <div className="rounded-2xl bg-[var(--track)] p-3 text-xs">
              <div className="flex items-center justify-between text-[var(--muted)]">
                <span>Chế độ chạy</span>
                <span className="font-semibold text-[var(--accent)]">
                  {settings.executionMode === 'graph_api' ? 'Graph API' : 'Sandbox'}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[var(--muted)] tabular-nums">
                <span>Tổng Page / Nhóm</span>
                <span className="font-semibold text-[var(--text)]">
                  {pages.length} / {groups.length}
                </span>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Main Column: Floating Sticky Liquid Glass Top Bar + Scrollable Workspace */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-hidden">
        {/* Floating DoGia Top Bar (.lg-bar rounded-[28px]) */}
        <header className="lg-bar z-20 flex flex-wrap items-center justify-between gap-3 rounded-[28px] px-5 py-3">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold tracking-tight text-[var(--text)] text-balance">
              {currentHeading}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* DoGia Segmented Control for 4 Steps */}
            <div className="lg-seg" role="group" aria-label="Điều hướng 4 bước">
              {WORKFLOW_STEPS.map((s) => {
                const isCurrent = activeTab === s.key;
                return (
                  <button
                    key={s.key}
                    type="button"
                    aria-pressed={isCurrent}
                    onClick={() => setActiveTab(s.key)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-150',
                      isCurrent
                        ? 'lg-seg-active'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    )}
                  >
                    <span className="tabular-nums">{s.stepNumber}.</span>
                    <span>{s.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {/* Quick Glass Material Toggle (Crystal Gloss ↔ DoGia Frosted) */}
            <button
              type="button"
              aria-label="Chuyển kiểu kính bóng hoặc kính mờ"
              title={glassStyle === 'glossy' ? 'Đang dùng Kính bóng (bấm để sang Kính mờ)' : 'Đang dùng Kính mờ (bấm để sang Kính bóng)'}
              onClick={() => setGlassStyle((s) => (s === 'glossy' ? 'frosted' : 'glossy'))}
              className="lg-btn inline-flex h-9 items-center gap-1.5 px-3 text-xs font-semibold text-[var(--text)]"
            >
              <Sparkles className={cn('size-3.5', glassStyle === 'glossy' ? 'text-[var(--accent)]' : 'text-[var(--muted)]')} />
              <span className="hidden sm:inline">
                {glassStyle === 'glossy' ? 'Kính bóng' : 'Kính mờ'}
              </span>
            </button>

            {/* Glass Tuning Popover (Opacity + Gloss Sliders) */}
            <div className="relative" ref={tintPopoverRef}>
              <button
                type="button"
                aria-label="Điều chỉnh hiệu ứng kính"
                title="Tùy chỉnh kính (Độ đục & Độ bóng)"
                onClick={() => setTintMenuOpen((o) => !o)}
                className="lg-btn inline-flex size-9 items-center justify-center text-[var(--muted)] hover:text-[var(--text)]"
              >
                <SlidersHorizontal className="size-4" />
              </button>
              {tintMenuOpen && (
                <div className="lg-dialog absolute right-0 top-11 z-40 w-64 space-y-3.5 rounded-2xl p-4 text-xs">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between font-semibold text-[var(--text)]">
                      <span>Chất liệu kính</span>
                    </div>
                    <div className="lg-seg w-full">
                      <button
                        type="button"
                        onClick={() => setGlassStyle('glossy')}
                        className={cn(
                          'flex-1 rounded-full py-1.5 text-xs font-semibold transition-all',
                          glassStyle === 'glossy' ? 'lg-seg-active' : 'text-[var(--muted)]'
                        )}
                      >
                        Kính bóng
                      </button>
                      <button
                        type="button"
                        onClick={() => setGlassStyle('frosted')}
                        className={cn(
                          'flex-1 rounded-full py-1.5 text-xs font-semibold transition-all',
                          glassStyle === 'frosted' ? 'lg-seg-active' : 'text-[var(--muted)]'
                        )}
                      >
                        Kính mờ
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between font-semibold text-[var(--text)]">
                      <span className="inline-flex items-center gap-1.5">
                        <Contrast className="size-3.5 text-[var(--accent)]" />
                        Độ đục nền kính
                      </span>
                      <span className="tabular-nums text-[var(--muted)]">
                        {Math.round(glassTint * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      aria-label="Độ đục nền kính"
                      value={glassTint}
                      onChange={(e) => setGlassTint(Number(e.target.value))}
                      className="mt-2 w-full accent-[var(--accent)]"
                    />
                    <div className="mt-0.5 flex justify-between text-[11px] text-[var(--faint)]">
                      <span>Trong suốt</span>
                      <span>Mờ đục</span>
                    </div>
                  </div>

                  {glassStyle === 'glossy' && (
                    <div>
                      <div className="flex items-center justify-between font-semibold text-[var(--text)]">
                        <span className="inline-flex items-center gap-1.5">
                          <Sparkles className="size-3.5 text-[var(--accent)]" />
                          Độ phản chiếu bóng
                        </span>
                        <span className="tabular-nums text-[var(--muted)]">
                          {Math.round(glossLevel * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        aria-label="Độ phản chiếu bóng"
                        value={glossLevel}
                        onChange={(e) => setGlossLevel(Number(e.target.value))}
                        className="mt-2 w-full accent-[var(--accent)]"
                      />
                      <div className="mt-0.5 flex justify-between text-[11px] text-[var(--faint)]">
                        <span>Nhẹ</span>
                        <span>Pha lê bóng</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Theme Switcher Button (DoGia Light / Dark) */}
            <button
              type="button"
              aria-label="Đổi giao diện sáng hoặc tối"
              title={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="lg-btn inline-flex size-9 items-center justify-center text-[var(--text)]"
            >
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto px-0.5 pb-4">
          {loading ? (
            <div className="space-y-4">
              <div className="lg-surface h-24 animate-pulse" />
              <div className="lg-surface h-96 animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'step1' && (
                <Step1Categories
                  categories={categories}
                  accounts={accounts}
                  activeCheckJob={activeCheckJob}
                  onRefresh={loadAll}
                  onNotify={notify}
                  onGoNextStep={() => setActiveTab('step2')}
                />
              )}
              {activeTab === 'step2' && (
                <Step2ScanPages
                  categories={categories}
                  accounts={accounts}
                  pages={pages}
                  activeScanPagesJob={activeScanPagesJob}
                  activeScanMetricsJob={activeScanMetricsJob}
                  onNotify={notify}
                  onGoNextStep={() => setActiveTab('step3')}
                />
              )}
              {activeTab === 'step3' && (
                <Step3ScanGroups
                  categories={categories}
                  pages={pages}
                  groups={groups}
                  activeScanGroupsJob={activeScanGroupsJob}
                  onRefresh={loadAll}
                  onNotify={notify}
                  onGoNextStep={() => setActiveTab('step4')}
                />
              )}
              {activeTab === 'step4' && (
                <Step4PostGroups
                  pages={pages}
                  templates={templates}
                  postLogs={postLogs}
                  pagePostStatuses={pagePostStatuses}
                  activePostJob={activePostJob}
                  defaultMaxPostsPerDay={settings.defaultMaxPostsPerPagePerDay}
                  onRefreshLogs={refreshLogsOnly}
                  onNotify={notify}
                />
              )}
              {activeTab === 'schedule' && (
                <ScheduleCalendarView
                  pages={pages}
                  templates={templates}
                  scheduledPosts={scheduledPosts}
                  activeScheduleJob={activeScheduleJob}
                  onRefresh={loadAll}
                  onNotify={notify}
                />
              )}
              {activeTab === 'analytics' && (
                <AnalyticsView pages={pages} onNotify={notify} />
              )}
              {activeTab === 'templates' && (
                <ContentLibraryView
                  templates={templates}
                  onRefresh={loadAll}
                  onNotify={notify}
                />
              )}
              {activeTab === 'settings' && (
                <SettingsView
                  settings={settings}
                  jobs={jobs}
                  onRefreshAll={loadAll}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </main>
      </div>

      <ActionToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
