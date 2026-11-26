import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckSquare,
  Globe,
  Lock,
  Search,
  Square,
  Upload,
  Users,
} from 'lucide-react';
import type { Category, JobRecord, ManagedPage, PageGroup } from '@shared/types';
import { api } from '@/lib/api';
import { cn, formatNumber } from '@/lib/utils';
import { AppCheckbox, StartStopButton } from './ui/Primitives';

interface Step3ScanGroupsProps {
  categories: Category[];
  pages: ManagedPage[];
  groups: PageGroup[];
  activeScanGroupsJob: JobRecord | null;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onGoNextStep: () => void;
}

export function Step3ScanGroups({
  categories,
  pages,
  groups,
  activeScanGroupsJob,
  onRefresh,
  onNotify,
  onGoNextStep,
}: Step3ScanGroupsProps) {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [pageSearch, setPageSearch] = useState('');
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>(() =>
    pages.slice(0, 2).map((p) => p.id)
  );
  const [onlySelectedPagesGroups, setOnlySelectedPagesGroups] = useState(false);
  const [groupSearch, setGroupSearch] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteVal, setEditingNoteVal] = useState('');

  const filteredPages = useMemo(() => {
    const q = pageSearch.trim().toLowerCase();
    return pages.filter((p) => {
      const catOk = selectedCategoryId === 'all' || p.categoryId === selectedCategoryId;
      const qOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.pageId.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [pages, selectedCategoryId, pageSearch]);

  const filteredGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    return groups.filter((g) => {
      const pageOk =
        !onlySelectedPagesGroups ||
        selectedPageIds.length === 0 ||
        selectedPageIds.includes(g.pageDbId);
      const qOk =
        !q ||
        g.name.toLowerCase().includes(q) ||
        g.groupId.toLowerCase().includes(q) ||
        g.pageName.toLowerCase().includes(q);
      return pageOk && qOk;
    });
  }, [groups, onlySelectedPagesGroups, selectedPageIds, groupSearch]);

  const allPagesSelected =
    filteredPages.length > 0 && filteredPages.every((p) => selectedPageIds.includes(p.id));
  const somePagesSelected =
    !allPagesSelected && filteredPages.some((p) => selectedPageIds.includes(p.id));

  const handleStartScanGroups = async () => {
    try {
      const targetIds =
        selectedPageIds.length > 0 ? selectedPageIds : filteredPages.map((p) => p.id);
      if (targetIds.length === 0) {
        onNotify('Vui lòng chọn ít nhất 1 Page để quét nhóm', 'error');
        return;
      }
      await api.startScanGroups(targetIds);
      onNotify('Bắt đầu hành động thành công', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể bắt đầu quét nhóm', 'error');
    }
  };

  const handleStopScanGroups = async () => {
    if (!activeScanGroupsJob) return;
    await api.stopJob(activeScanGroupsJob.id);
    onNotify('Đang dừng quét nhóm...', 'info');
  };

  const handleToggleGroup = async (group: PageGroup, checked: boolean) => {
    try {
      await api.toggleGroupSelected(group.id, checked);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể cập nhật lựa chọn nhóm', 'error');
    }
  };

  const handleBulkToggleGroups = async (selected: boolean) => {
    const ids = filteredGroups.map((g) => g.id);
    if (ids.length === 0) return;
    try {
      await api.bulkToggleGroups(ids, selected);
      await onRefresh();
      onNotify(
        selected ? `Đã chọn ${ids.length} nhóm để đăng bài` : `Đã bỏ chọn ${ids.length} nhóm`,
        'info'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Thao tác thất bại', 'error');
    }
  };

  const handleSaveNote = async (pageId: string) => {
    try {
      await api.updatePageNote(pageId, editingNoteVal);
      setEditingNoteId(null);
      await onRefresh();
    } catch {
      onNotify('Không thể lưu ghi chú', 'error');
    }
  };

  const handleExportGroups = () => {
    window.open('/api/groups/export', '_blank', 'noopener');
    onNotify('Đang xuất danh sách hội nhóm (.csv)...', 'info');
  };

  return (
    <div className="space-y-4">
      {/* Top Card: Danh sách Page để quét nhóm (Matches frame_26.png & frame_30.png) */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Lọc Page theo danh mục"
              value={selectedCategoryId}
              onChange={(e) => setSelectedCategoryId(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="all">Tất cả danh mục</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={pageSearch}
                onChange={(e) => setPageSearch(e.target.value)}
                placeholder="Tìm tên Page hoặc ID..."
                className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <StartStopButton
              running={Boolean(activeScanGroupsJob)}
              onStart={handleStartScanGroups}
              onStop={handleStopScanGroups}
            />

            <span className="text-sm text-slate-600 tabular-nums">
              Đã chọn: <strong className="text-blue-600">{selectedPageIds.length}</strong> /{' '}
              {filteredPages.length} Page
            </span>
          </div>

          {activeScanGroupsJob && (
            <div className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 tabular-nums">
              Đang quét nhóm: {activeScanGroupsJob.processed}/{activeScanGroupsJob.total} Page
            </div>
          )}
        </div>

        <div className="max-h-72 overflow-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-700">
                <th className="w-10 px-4 py-2.5">
                  <AppCheckbox
                    checked={allPagesSelected ? true : somePagesSelected ? 'indeterminate' : false}
                    onCheckedChange={(val) =>
                      setSelectedPageIds(val ? filteredPages.map((p) => p.id) : [])
                    }
                    ariaLabel="Chọn tất cả Page để quét nhóm"
                  />
                </th>
                <th className="px-3 py-2.5">ID Page</th>
                <th className="px-3 py-2.5">Tên Page</th>
                <th className="px-3 py-2.5">Danh mục</th>
                <th className="px-3 py-2.5">Ghi chú</th>
                <th className="px-3 py-2.5">Quá trình</th>
                <th className="px-4 py-2.5">Kết quả</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPages.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                    Không có Page nào khớp bộ lọc.
                  </td>
                </tr>
              ) : (
                filteredPages.map((pg) => {
                  const checked = selectedPageIds.includes(pg.id);
                  const isScanning = pg.groupScanProgress === 'Đang quét...';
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
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-600 tabular-nums">
                        {pg.pageId}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-900">{pg.name}</td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {pg.categoryName}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-600">
                        {editingNoteId === pg.id ? (
                          <input
                            type="text"
                            autoFocus
                            value={editingNoteVal}
                            onChange={(e) => setEditingNoteVal(e.target.value)}
                            onBlur={() => handleSaveNote(pg.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveNote(pg.id);
                              if (e.key === 'Escape') setEditingNoteId(null);
                            }}
                            className="w-36 rounded border border-blue-400 px-2 py-0.5 text-xs focus:outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(pg.id);
                              setEditingNoteVal(pg.note);
                            }}
                            className="text-left text-slate-600 hover:text-blue-600"
                          >
                            {pg.note || '-'}
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs tabular-nums">
                        <span
                          className={cn(
                            'inline-flex rounded-full px-2 py-0.5 font-medium',
                            isScanning
                              ? 'bg-amber-50 text-amber-700'
                              : pg.groupScanProgress === '100%'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'text-slate-500'
                          )}
                        >
                          {pg.groupScanProgress || '-'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium text-slate-700 tabular-nums">
                        {pg.groupScanResult || '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom Card: Danh sách hội nhóm đã quét (Matches frame_32.png!) */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Users className="size-4 text-blue-600" />
              <span>Danh sách nhóm đã quét</span>
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 tabular-nums">
                {filteredGroups.length} nhóm
              </span>
            </h3>

            <div className="ml-2 inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setOnlySelectedPagesGroups(false)}
                className={cn(
                  'rounded-md px-2.5 py-1 font-medium transition-colors',
                  !onlySelectedPagesGroups
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Tất cả nhóm
              </button>
              <button
                type="button"
                onClick={() => setOnlySelectedPagesGroups(true)}
                className={cn(
                  'rounded-md px-2.5 py-1 font-medium transition-colors',
                  onlySelectedPagesGroups
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Nhóm của Page đang chọn ({selectedPageIds.length})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                placeholder="Tìm tên nhóm / ID nhóm..."
                className="h-8 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => handleBulkToggleGroups(true)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <CheckSquare className="size-3.5 text-blue-600" />
              <span>Chọn tất cả</span>
            </button>
            <button
              type="button"
              onClick={() => handleBulkToggleGroups(false)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Square className="size-3.5 text-slate-400" />
              <span>Bỏ chọn</span>
            </button>
            <button
              type="button"
              onClick={handleExportGroups}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="size-3.5 text-slate-500" />
              <span>Xuất dữ liệu</span>
            </button>
          </div>
        </div>

        <div className="max-h-80 overflow-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-700">
                <th className="w-12 px-4 py-2.5">Đăng</th>
                <th className="px-3 py-2.5">Tên nhóm</th>
                <th className="px-3 py-2.5">ID nhóm</th>
                <th className="px-3 py-2.5">Thuộc Page</th>
                <th className="px-3 py-2.5 text-right">Thành viên</th>
                <th className="px-3 py-2.5">Loại nhóm</th>
                <th className="px-4 py-2.5">Kiểm duyệt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredGroups.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                    Chưa có nhóm nào cho lựa chọn này. Hãy tích chọn Page ở bảng trên và bấm{' '}
                    <strong>Bắt đầu</strong> để quét tự động.
                  </td>
                </tr>
              ) : (
                filteredGroups.map((grp) => (
                  <tr key={grp.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <AppCheckbox
                        checked={grp.selectedForPost}
                        onCheckedChange={(val) => handleToggleGroup(grp, val)}
                        ariaLabel={`Chọn nhóm ${grp.name} để đăng bài`}
                      />
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">{grp.name}</td>
                    <td className="px-3 py-2.5 font-mono text-xs text-slate-600 tabular-nums">
                      {grp.groupId}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-700">{grp.pageName}</td>
                    <td className="px-3 py-2.5 text-right text-xs font-medium text-slate-800 tabular-nums">
                      {formatNumber(grp.memberCount)}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        {grp.privacy === 'Công khai' ? (
                          <Globe className="size-3.5 text-emerald-600" />
                        ) : (
                          <Lock className="size-3.5 text-amber-600" />
                        )}
                        {grp.privacy}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2 py-0.5 font-medium',
                          grp.requiresApproval
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-emerald-50 text-emerald-700'
                        )}
                      >
                        {grp.requiresApproval ? 'Cần duyệt' : 'Đăng trực tiếp'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/50 px-4 py-3">
          <span className="text-xs text-slate-500">
            Các nhóm được đánh dấu ở cột <strong>Đăng</strong> có thể sử dụng ở chế độ &ldquo;Đăng theo nhóm đã chọn&rdquo; tại Bước 4.
          </span>
          <button
            type="button"
            onClick={onGoNextStep}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <span>Tiếp tục Bước 4: Đăng vào Nhóm</span>
            <ArrowRight className="size-3.5" />
          </button>
        </div>
      </section>
    </div>
  );
}
