import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  FileText,
  FolderKanban,
  LayoutGrid,
  Menu,
  SearchCheck,
  Send,
  Settings,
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

  // Subscribe to live SSE stream from backend JobEngine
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
    if (activeTab === 'schedule') return 'Lịch đăng bài lên Page (Meta Pages API & CSV)';
    if (activeTab === 'analytics') return 'Báo cáo xu hướng chỉ số Page';
    if (activeTab === 'templates') return 'Kho nội dung bài viết';
    return 'Cài đặt hệ thống & Meta Graph API';
  }, [activeTab]);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-slate-50 text-slate-900">
      {/* Left Collapsible Sidebar */}
      <aside
        className={cn(
          'flex shrink-0 flex-col border-r border-slate-200 bg-white transition-all duration-150',
          sidebarOpen ? 'w-60' : 'w-16'
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-200 px-3.5">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
              <LayoutGrid className="size-4" />
            </div>
            {sidebarOpen && (
              <div className="min-w-0">
                <span className="block truncate text-sm font-bold text-slate-900">SocialGrid</span>
                <span className="block truncate text-[11px] font-medium text-slate-500">
                  MKT Page Manager
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label="Thu gọn hoặc mở rộng thanh điều hướng"
            onClick={() => setSidebarOpen((o) => !o)}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <Menu className="size-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
          {sidebarOpen && (
            <p className="px-2.5 pb-1 pt-1 text-[11px] font-semibold uppercase text-slate-400">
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
                  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors duration-150',
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                )}
              >
                <span
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-bold tabular-nums',
                    active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                  )}
                >
                  {step.stepNumber}
                </span>
                {sidebarOpen && (
                  <>
                    <span className="flex-1 truncate">{step.shortLabel}</span>
                    <Icon className="size-4 shrink-0 opacity-70" />
                  </>
                )}
              </button>
            );
          })}

          <div className="my-3 border-t border-slate-100" />
          {sidebarOpen && (
            <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase text-slate-400">
              Xuất bản &amp; Phân tích
            </p>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            title="Lịch đăng Page & Nhập CSV"
            className={cn(
              'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors duration-150',
              activeTab === 'schedule'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            )}
          >
            <Calendar className="size-4 shrink-0" />
            {sidebarOpen && (
              <span className="flex-1 truncate">
                Lịch đăng Page{' '}
                <span className="ml-1 text-xs text-slate-400 tabular-nums">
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
              'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors duration-150',
              activeTab === 'analytics'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            )}
          >
            <TrendingUp className="size-4 shrink-0" />
            {sidebarOpen && <span className="flex-1 truncate">Báo cáo xu hướng</span>}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('templates')}
            title="Kho nội dung bài viết"
            className={cn(
              'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors duration-150',
              activeTab === 'templates'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            )}
          >
            <FileText className="size-4 shrink-0" />
            {sidebarOpen && (
              <span className="flex-1 truncate">
                Kho nội dung{' '}
                <span className="ml-1 text-xs text-slate-400 tabular-nums">({templates.length})</span>
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            title="Cài đặt & Meta Graph API"
            className={cn(
              'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors duration-150',
              activeTab === 'settings'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            )}
          >
            <Settings className="size-4 shrink-0" />
            {sidebarOpen && <span className="flex-1 truncate">Cài đặt & API</span>}
          </button>
        </nav>

        {sidebarOpen && (
          <div className="border-t border-slate-200 p-3">
            <div className="rounded-lg bg-slate-50 p-2.5 text-xs">
              <div className="flex items-center justify-between text-slate-600">
                <span>Chế độ chạy</span>
                <span className="font-semibold text-blue-700">
                  {settings.executionMode === 'graph_api' ? 'Graph API' : 'Sandbox'}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-slate-500 tabular-nums">
                <span>Tổng Page / Nhóm</span>
                <span className="font-medium text-slate-800">
                  {pages.length} / {groups.length}
                </span>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar with 4-Step Progress Stepper */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-slate-900 text-balance">
              {currentHeading}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {WORKFLOW_STEPS.map((s) => {
              const isCurrent = activeTab === s.key;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setActiveTab(s.key)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors duration-150',
                    isCurrent
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700'
                  )}
                >
                  <span className="tabular-nums">{s.stepNumber}.</span>
                  <span>{s.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <div className="space-y-4">
              <div className="h-24 animate-pulse rounded-xl bg-slate-200/70" />
              <div className="h-96 animate-pulse rounded-xl bg-slate-200/70" />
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
