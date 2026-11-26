import React, { useState } from 'react';
import { CheckCircle2, Info, KeyRound, RotateCcw, Save, Server, XCircle } from 'lucide-react';
import type { AppSettings, ExecutionMode, JobRecord } from '@shared/types';
import { api } from '@/lib/api';
import { cn, formatDateTime } from '@/lib/utils';
import { ConfirmAlertDialog } from './ui/Primitives';

interface SettingsViewProps {
  settings: AppSettings;
  jobs: JobRecord[];
  onRefreshAll: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const JOB_TYPE_LABELS: Record<JobRecord['type'], string> = {
  check_accounts: 'Kiểm tra tài khoản',
  scan_pages: 'Quét danh sách Page',
  scan_page_metrics: 'Cập nhật chỉ số Page',
  scan_groups: 'Quét nhóm của Page',
  post_groups: 'Đăng bài vào nhóm',
  schedule_posts: 'Lên lịch bài hàng loạt (Page)',
};

export function SettingsView({
  settings,
  jobs,
  onRefreshAll,
  onNotify,
}: SettingsViewProps) {
  const [executionMode, setExecutionMode] = useState<ExecutionMode>(settings.executionMode);
  const [graphApiVersion, setGraphApiVersion] = useState(settings.graphApiVersion);
  const [defaultDelaySeconds, setDefaultDelaySeconds] = useState(settings.defaultDelaySeconds);
  const [defaultMaxPostsPerPagePerDay, setDefaultMaxPostsPerPagePerDay] = useState(
    settings.defaultMaxPostsPerPagePerDay ?? 10
  );
  const [saving, setSaving] = useState(false);

  const [testToken, setTestToken] = useState('');
  const [testing, setTesting] = useState(false);
  const [tokenResult, setTokenResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateSettings({
        executionMode,
        graphApiVersion,
        defaultDelaySeconds,
        defaultMaxPostsPerPagePerDay,
      });
      await onRefreshAll();
      onNotify('Đã lưu cấu hình hệ thống', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lưu cấu hình thất bại', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestToken = async () => {
    if (!testToken.trim()) {
      setTokenResult({ ok: false, text: 'Vui lòng nhập Access Token để kiểm tra' });
      return;
    }
    setTesting(true);
    setTokenResult(null);
    try {
      const res = await api.testGraphToken(testToken, graphApiVersion);
      setTokenResult({
        ok: true,
        text: `Kết nối thành công: ${res.user?.name ?? 'User'} (ID: ${res.user?.id ?? '-'})`,
      });
    } catch (err) {
      setTokenResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Token không hợp lệ hoặc đã hết hạn',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleResetDemo = async () => {
    await api.resetDemoData();
    setResetConfirmOpen(false);
    await onRefreshAll();
    onNotify('Đã khôi phục dữ liệu mẫu mặc định', 'success');
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* General Settings */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2">
            <Server className="size-4 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-900">Cấu hình vận hành & Meta Graph API</h2>
          </div>

          <form onSubmit={handleSaveSettings} className="mt-4 space-y-4">
            <div>
              <label htmlFor="set-mode" className="block text-sm font-medium text-slate-700">
                Chế độ thực thi mặc định
              </label>
              <select
                id="set-mode"
                value={executionMode}
                onChange={(e) => setExecutionMode(e.target.value as ExecutionMode)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              >
                <option value="sandbox">Sandbox mô phỏng (Chạy ngay không cần Token)</option>
                <option value="graph_api">Meta Graph API (Dùng Access Token chính thức)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="set-ver" className="block text-sm font-medium text-slate-700">
                  Phiên bản Graph API
                </label>
                <input
                  id="set-ver"
                  type="text"
                  value={graphApiVersion}
                  onChange={(e) => setGraphApiVersion(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="set-delay" className="block text-sm font-medium text-slate-700">
                  Giãn cách (giây)
                </label>
                <input
                  id="set-delay"
                  type="number"
                  min={1}
                  max={300}
                  value={defaultDelaySeconds}
                  onChange={(e) => setDefaultDelaySeconds(Math.max(1, Number(e.target.value) || 30))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="set-cap" className="block text-sm font-medium text-slate-700">
                  Trần bài/Page/ngày
                </label>
                <input
                  id="set-cap"
                  type="number"
                  min={1}
                  max={100}
                  value={defaultMaxPostsPerPagePerDay}
                  onChange={(e) =>
                    setDefaultMaxPostsPerPagePerDay(Math.max(1, Number(e.target.value) || 10))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <Info className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <p className="text-pretty">
                <strong>Lưu ý chính sách Meta:</strong> Từ Graph API v19.0 (22/04/2024), Meta đã ngừng hỗ trợ Facebook Groups API trên mọi phiên bản. Vì vậy chế độ <strong>Meta Graph API</strong> áp dụng chính thức cho <strong>Bước 1–2</strong> (xác thực Token, quét Page &amp; chỉ số); <strong>Bước 3–4</strong> vận hành an toàn qua chế độ <strong>Sandbox</strong> kết hợp SafeGuard (không dùng scraping/automation trái chính sách Meta).
              </p>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
              >
                <RotateCcw className="size-3.5" />
                <span>Khôi phục dữ liệu mẫu</span>
              </button>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Save className="size-4" />
                <span>{saving ? 'Đang lưu...' : 'Lưu cài đặt'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Graph API Token Tester */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-900">Kiểm tra kết nối Meta Access Token</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 text-pretty">
            Dán User/Page Access Token từ Meta for Developers để kiểm tra trực tiếp quyền kết nối trước khi gán vào tài khoản ở Bước 1.
          </p>

          <div className="mt-4 space-y-3">
            <textarea
              rows={3}
              value={testToken}
              onChange={(e) => setTestToken(e.target.value)}
              placeholder="EAAGm0PX4ZCps..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <button
              type="button"
              disabled={testing}
              onClick={handleTestToken}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <span>{testing ? 'Đang kiểm tra...' : 'Kiểm tra Token'}</span>
            </button>

            {tokenResult && (
              <div
                className={cn(
                  'flex items-start gap-2 rounded-lg border p-3 text-xs font-medium',
                  tokenResult.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-700'
                )}
              >
                {tokenResult.ok ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <XCircle className="mt-0.5 size-4 shrink-0" />
                )}
                <span>{tokenResult.text}</span>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Job History Table */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Lịch sử tác vụ hệ thống</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Thời gian</th>
                <th className="px-3 py-2.5 font-semibold">Loại tác vụ</th>
                <th className="px-3 py-2.5 font-semibold">Tiến độ</th>
                <th className="px-3 py-2.5 font-semibold">Tóm tắt</th>
                <th className="px-4 py-2.5 font-semibold">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Chưa có tác vụ nào được chạy trong phiên này.
                  </td>
                </tr>
              ) : (
                jobs.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-500 tabular-nums">
                      {formatDateTime(j.startedAt)}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">
                      {JOB_TYPE_LABELS[j.type]}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 tabular-nums">
                      {j.processed}/{j.total} (OK: {j.succeeded}, Lỗi: {j.failed})
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{j.summary}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2 py-0.5 font-semibold',
                          j.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : j.status === 'running'
                              ? 'bg-blue-50 text-blue-700'
                              : j.status === 'stopped'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-red-50 text-red-700'
                        )}
                      >
                        {j.status === 'completed'
                          ? 'Hoàn tất'
                          : j.status === 'running'
                            ? 'Đang chạy'
                            : j.status === 'stopped'
                              ? 'Đã dừng'
                              : 'Lỗi'}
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
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title="Khôi phục dữ liệu mẫu ban đầu?"
        description="Toàn bộ danh mục, tài khoản, Page, nhóm và nhật ký hiện tại sẽ được đặt lại về bộ dữ liệu mẫu SocialGrid."
        confirmLabel="Khôi phục"
        onConfirm={handleResetDemo}
      />
    </div>
  );
}
