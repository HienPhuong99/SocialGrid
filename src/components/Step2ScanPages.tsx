import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Filter,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type { Account, Category, JobRecord, ManagedPage } from '@shared/types';
import { api } from '@/lib/api';
import { cn, formatNumber } from '@/lib/utils';
import { AppCheckbox, StartStopButton } from './ui/Primitives';

interface Step2ScanPagesProps {
  categories: Category[];
  accounts: Account[];
  pages: ManagedPage[];
  activeScanPagesJob: JobRecord | null;
  activeScanMetricsJob: JobRecord | null;
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onGoNextStep: () => void;
}

export function Step2ScanPages({
  categories,
  accounts,
  pages,
  activeScanPagesJob,
  activeScanMetricsJob,
  onNotify,
  onGoNextStep,
}: Step2ScanPagesProps) {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [showLiveOnly, setShowLiveOnly] = useState(false);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>([]);
  const [pageSearchInput, setPageSearchInput] = useState('');
  const [pageSearch, setPageSearch] = useState('');
  const [pageSize, setPageSize] = useState<number>(1000);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const filteredAccounts = useMemo(() => {
    return accounts.filter((a) => {
      const catOk = selectedCategoryId === 'all' || a.categoryId === selectedCategoryId;
      const liveOk = !showLiveOnly || a.status === 'live';
      return catOk && liveOk;
    });
  }, [accounts, selectedCategoryId, showLiveOnly]);

  const accountStats = useMemo(() => {
    const total = filteredAccounts.length;
    const live = filteredAccounts.filter((a) => a.status === 'live').length;
    const die = filteredAccounts.filter((a) => a.status === 'die').length;
    const selected = filteredAccounts.filter((a) => selectedAccountIds.includes(a.id)).length;
    return { total, live, die, selected };
  }, [filteredAccounts, selectedAccountIds]);

  const filteredPages = useMemo(() => {
    const q = pageSearch.trim().toLowerCase();
    return pages.filter((p) => {
      const catOk = selectedCategoryId === 'all' || p.categoryId === selectedCategoryId;
      const accOk = selectedAccountIds.length === 0 || selectedAccountIds.includes(p.accountId);
      const qOk = !q || p.name.toLowerCase().includes(q) || p.pageId.toLowerCase().includes(q);
      return catOk && accOk && qOk;
    });
  }, [pages, selectedCategoryId, selectedAccountIds, pageSearch]);

  const totalPagesCount = Math.max(1, Math.ceil(filteredPages.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPagesCount);
  const paginatedPages = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredPages.slice(start, start + pageSize);
  }, [filteredPages, safeCurrentPage, pageSize]);

  const allAccSelected =
    filteredAccounts.length > 0 &&
    filteredAccounts.every((a) => selectedAccountIds.includes(a.id));
  const someAccSelected =
    !allAccSelected && filteredAccounts.some((a) => selectedAccountIds.includes(a.id));

  const allPagesSelected =
    paginatedPages.length > 0 &&
    paginatedPages.every((p) => selectedPageIds.includes(p.id));
  const somePagesSelected =
    !allPagesSelected && paginatedPages.some((p) => selectedPageIds.includes(p.id));

  const handleStartScanPages = async () => {
    try {
      const targetAccIds =
        selectedAccountIds.length > 0
          ? selectedAccountIds
          : filteredAccounts.filter((a) => a.status !== 'die').map((a) => a.id);
      if (targetAccIds.length === 0) {
        onNotify('Không có tài khoản Live nào để quét Page', 'error');
        return;
      }
      await api.startScanPages(targetAccIds);
      onNotify('Bắt đầu hành động thành công', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể bắt đầu quét Page', 'error');
    }
  };

  const handleStopScanPages = async () => {
    if (!activeScanPagesJob) return;
    await api.stopJob(activeScanPagesJob.id);
    onNotify('Đang dừng quét Page...', 'info');
  };

  const handleStartScanMetrics = async () => {
    try {
      const targetIds =
        selectedPageIds.length > 0 ? selectedPageIds : filteredPages.map((p) => p.id);
      if (targetIds.length === 0) {
        onNotify('Chưa có Page nào để cập nhật chỉ số', 'error');
        return;
      }
      await api.startScanPageMetrics(targetIds);
      onNotify('Bắt đầu hành động thành công', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể quét chỉ số Page', 'error');
    }
  };

  const handleStopScanMetrics = async () => {
    if (!activeScanMetricsJob) return;
    await api.stopJob(activeScanMetricsJob.id);
    onNotify('Đang dừng cập nhật chỉ số...', 'info');
  };

  const handleExportPages = () => {
    const qs = selectedCategoryId !== 'all' ? `?categoryId=${encodeURIComponent(selectedCategoryId)}` : '';
    window.open(`/api/pages/export${qs}`, '_blank', 'noopener');
    onNotify('Đang xuất dữ liệu Page (.csv)...', 'info');
  };

  return (
    <div className="space-y-4">
      {/* Top Card: Account Filter & Page Scan Trigger (Matches frame_15.png & frame_16.png) */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Category filter dropdown with clear X */}
            <div className="relative flex items-center">
              <select
                aria-label="Chọn danh mục tài khoản"
                value={selectedCategoryId}
                onChange={(e) => {
                  setSelectedCategoryId(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-9 rounded-lg border border-slate-300 bg-white pl-3 pr-14 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="all">Tất cả danh mục</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {selectedCategoryId !== 'all' && (
                <button
                  type="button"
                  aria-label="Xóa lọc danh mục"
                  onClick={() => setSelectedCategoryId('all')}
                  className="absolute right-7 inline-flex size-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            {/* Blue filter toggle square button (from frame_15.png) */}
            <button
              type="button"
              aria-label="Chỉ hiện tài khoản Live"
              title={showLiveOnly ? 'Đang lọc: Chỉ tài khoản Live' : 'Lọc chỉ tài khoản Live'}
              onClick={() => setShowLiveOnly((v) => !v)}
              className={cn(
                'inline-flex size-9 items-center justify-center rounded-lg border transition-colors duration-150',
                showLiveOnly
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100'
              )}
            >
              <Filter className="size-4" />
            </button>

            <StartStopButton
              running={Boolean(activeScanPagesJob)}
              onStart={handleStartScanPages}
              onStop={handleStopScanPages}
            />

            {/* Live Stats Strip: Tổng số / Live / Die / Đã chọn */}
            <div className="ml-1 flex flex-wrap items-center gap-4 text-sm tabular-nums">
              <span className="font-medium text-slate-700">
                Tổng số: <strong className="text-blue-600">{accountStats.total}</strong>
              </span>
              <span className="font-medium text-slate-700">
                Live: <strong className="text-emerald-600">{accountStats.live}</strong>
              </span>
              <span className="font-medium text-slate-700">
                Die: <strong className="text-red-600">{accountStats.die}</strong>
              </span>
              <span className="font-medium text-slate-700">
                Đã chọn: <strong className="text-slate-900">{accountStats.selected}</strong>
              </span>
            </div>
          </div>

          {activeScanPagesJob && (
            <div className="flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 tabular-nums">
              <span>
                Đang quét: {activeScanPagesJob.processed}/{activeScanPagesJob.total} tài khoản
              </span>
            </div>
          )}
        </div>

        {/* Compact Accounts Selector Table */}
        <div className="max-h-44 overflow-y-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600">
              <tr className="border-b border-slate-200">
                <th className="w-10 px-4 py-2">
                  <AppCheckbox
                    checked={allAccSelected ? true : someAccSelected ? 'indeterminate' : false}
                    onCheckedChange={(val) =>
                      setSelectedAccountIds(val ? filteredAccounts.map((a) => a.id) : [])
                    }
                    ariaLabel="Chọn tất cả tài khoản để quét Page"
                  />
                </th>
                <th className="px-3 py-2 font-semibold">UID</th>
                <th className="px-3 py-2 font-semibold">Tài khoản</th>
                <th className="px-3 py-2 font-semibold">Danh mục</th>
                <th className="px-3 py-2 text-center font-semibold">Trạng thái</th>
                <th className="px-4 py-2 text-right font-semibold">Số page</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAccounts.map((acc) => {
                const checked = selectedAccountIds.includes(acc.id);
                return (
                  <tr
                    key={acc.id}
                    className={cn(checked ? 'bg-blue-50/50' : 'hover:bg-slate-50')}
                  >
                    <td className="px-4 py-2">
                      <AppCheckbox
                        checked={checked}
                        onCheckedChange={(val) =>
                          setSelectedAccountIds((prev) =>
                            val ? [...prev, acc.id] : prev.filter((id) => id !== acc.id)
                          )
                        }
                        ariaLabel={`Chọn tài khoản ${acc.name}`}
                      />
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600 tabular-nums">{acc.uid}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">{acc.name}</td>
                    <td className="px-3 py-2 text-slate-600">{acc.categoryName}</td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2 py-0.5 font-semibold',
                          acc.status === 'live'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700'
                        )}
                      >
                        {acc.status === 'live' ? 'Live' : 'Die'}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-right font-semibold text-slate-900 tabular-nums">
                      {acc.pageCount}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom Main Card: Scanned Pages Table (Matches frame_01.png, frame_18.png, frame_22.png) */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        {/* Pagination & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <select
              aria-label="Số dòng mỗi trang"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 tabular-nums focus:border-blue-500 focus:outline-none"
            >
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={1000}>1000</option>
            </select>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Trang trước"
                disabled={safeCurrentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex size-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="inline-flex size-8 items-center justify-center rounded-md bg-blue-600 text-xs font-semibold text-white tabular-nums">
                {safeCurrentPage}
              </span>
              <button
                type="button"
                aria-label="Trang sau"
                disabled={safeCurrentPage >= totalPagesCount}
                onClick={() => setCurrentPage((p) => Math.min(totalPagesCount, p + 1))}
                className="inline-flex size-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
            <span className="ml-1 text-xs text-slate-500 tabular-nums">
              Hiển thị {paginatedPages.length}/{filteredPages.length} Page
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={pageSearchInput}
                onChange={(e) => {
                  setPageSearchInput(e.target.value);
                  if (!e.target.value.trim()) setPageSearch('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setPageSearch(pageSearchInput);
                    setCurrentPage(1);
                  }
                }}
                placeholder="Nhấn Enter để tìm kiếm"
                className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <StartStopButton
              running={Boolean(activeScanMetricsJob)}
              onStart={handleStartScanMetrics}
              onStop={handleStopScanMetrics}
              startLabel="Bắt đầu"
              stopLabel="Dừng lại"
            />

            <button
              type="button"
              onClick={handleExportPages}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="size-4 text-slate-500" />
              <span>Xuất dữ liệu</span>
            </button>
          </div>
        </div>

        {/* Exact Page Table Columns from frame_01.png & frame_22.png */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                <th className="w-10 px-4 py-3">
                  <AppCheckbox
                    checked={allPagesSelected ? true : somePagesSelected ? 'indeterminate' : false}
                    onCheckedChange={(val) =>
                      setSelectedPageIds(val ? paginatedPages.map((p) => p.id) : [])
                    }
                    ariaLabel="Chọn tất cả Page"
                  />
                </th>
                <th className="min-w-48 px-3 py-3">Tên page</th>
                <th className="px-3 py-3">ID page</th>
                <th className="px-3 py-3 text-right">Lượt like</th>
                <th className="px-3 py-3 text-right">Lượt theo dõi</th>
                <th className="px-3 py-3 text-right">Người mới theo dõi</th>
                <th className="px-3 py-3 text-right">Số lượt xem</th>
                <th className="px-3 py-3 text-right">Lượng tương tác với bài viết</th>
                <th className="px-4 py-3">Ngày tạo page</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedPages.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-sm text-slate-500">
                    Chưa có Page nào. Hãy bấm <strong>Bắt đầu</strong> ở thanh trên để quét danh sách Page từ tài khoản.
                  </td>
                </tr>
              ) : (
                paginatedPages.map((pg) => {
                  const checked = selectedPageIds.includes(pg.id);
                  return (
                    <tr
                      key={pg.id}
                      className={cn(
                        'transition-colors duration-100',
                        checked ? 'bg-blue-50/50' : 'hover:bg-slate-50'
                      )}
                    >
                      <td className="px-4 py-2.5">
                        <AppCheckbox
                          checked={checked}
                          onCheckedChange={(val) =>
                            setSelectedPageIds((prev) =>
                              val ? [...prev, pg.id] : prev.filter((id) => id !== pg.id)
                            )
                          }
                          ariaLabel={`Chọn Page ${pg.name}`}
                        />
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-900">
                        <span className="block max-w-xs truncate" title={pg.name}>
                          {pg.name}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-600 tabular-nums">
                        {pg.pageId}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-800 tabular-nums">
                        {formatNumber(pg.likes)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-800 tabular-nums">
                        {formatNumber(pg.followers)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-emerald-700 tabular-nums">
                        {pg.newFollowers > 0 ? `+${formatNumber(pg.newFollowers)}` : '0'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                        {formatNumber(pg.views)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-blue-700 tabular-nums">
                        {formatNumber(pg.postInteractions)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">
                        {pg.pageCreatedAt || '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/50 px-4 py-3">
          <div className="text-xs text-slate-500 tabular-nums">
            Tổng lượt xem:{' '}
            <strong className="text-slate-800">
              {formatNumber(filteredPages.reduce((sum, p) => sum + p.views, 0))}
            </strong>{' '}
            • Tổng tương tác bài viết:{' '}
            <strong className="text-blue-700">
              {formatNumber(filteredPages.reduce((sum, p) => sum + p.postInteractions, 0))}
            </strong>
          </div>
          <button
            type="button"
            onClick={onGoNextStep}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <span>Tiếp tục Bước 3: Quét Nhóm</span>
            <ArrowRight className="size-3.5" />
          </button>
        </div>
      </section>
    </div>
  );
}
