import React, { useMemo, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  ArrowRight,
  FolderPlus,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { Account, Category, ExecutionMode, JobRecord } from '@shared/types';
import { api } from '@/lib/api';
import { cn, formatDateTime } from '@/lib/utils';
import {
  AppCheckbox,
  AppDialog,
  AppTooltip,
  ConfirmAlertDialog,
  StartStopButton,
} from './ui/Primitives';

interface Step1CategoriesProps {
  categories: Category[];
  accounts: Account[];
  activeCheckJob: JobRecord | null;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onGoNextStep: () => void;
}

export function Step1Categories({
  categories,
  accounts,
  activeCheckJob,
  onRefresh,
  onNotify,
  onGoNextStep,
}: Step1CategoriesProps) {
  const [catSearchInput, setCatSearchInput] = useState('');
  const [catSearch, setCatSearch] = useState('');
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [accSearch, setAccSearch] = useState('');

  // Category modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catError, setCatError] = useState('');
  const [catSaving, setCatSaving] = useState(false);

  // Account modal state
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [accUid, setAccUid] = useState('');
  const [accName, setAccName] = useState('');
  const [accCategoryId, setAccCategoryId] = useState('');
  const [accMode, setAccMode] = useState<ExecutionMode>('sandbox');
  const [accToken, setAccToken] = useState('');
  const [accNote, setAccNote] = useState('');
  const [accError, setAccError] = useState('');
  const [accSaving, setAccSaving] = useState(false);

  // Destructive confirmation
  const [deleteCatTarget, setDeleteCatTarget] = useState<Category | null>(null);
  const [deleteAccTarget, setDeleteAccTarget] = useState<Account | null>(null);

  const visibleCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, catSearch]);

  const allCategoriesChecked =
    selectedCategoryIds.length === 0 ||
    (categories.length > 0 && selectedCategoryIds.length === categories.length);

  const filteredAccounts = useMemo(() => {
    const q = accSearch.trim().toLowerCase();
    return accounts.filter((a) => {
      const catMatch =
        selectedCategoryIds.length === 0 || selectedCategoryIds.includes(a.categoryId);
      const qMatch =
        !q ||
        a.name.toLowerCase().includes(q) ||
        a.uid.toLowerCase().includes(q) ||
        a.categoryName.toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [accounts, selectedCategoryIds, accSearch]);

  const stats = useMemo(() => {
    const total = filteredAccounts.length;
    const live = filteredAccounts.filter((a) => a.status === 'live').length;
    const die = filteredAccounts.filter((a) => a.status === 'die').length;
    return { total, live, die, selected: selectedAccountIds.length };
  }, [filteredAccounts, selectedAccountIds]);

  const openCreateCategory = () => {
    setEditingCat(null);
    setCatName('');
    setCatDesc('');
    setCatError('');
    setCatModalOpen(true);
  };

  const openEditCategory = (cat: Category) => {
    setEditingCat(cat);
    setCatName(cat.name);
    setCatDesc(cat.description);
    setCatError('');
    setCatModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = catName.trim();
    if (!trimmed) {
      setCatError('Vui lòng nhập tên danh mục');
      return;
    }
    setCatSaving(true);
    setCatError('');
    try {
      if (editingCat) {
        await api.updateCategory(editingCat.id, { name: trimmed, description: catDesc.trim() });
        onNotify(`Đã cập nhật danh mục "${trimmed}"`, 'success');
      } else {
        await api.createCategory({ name: trimmed, description: catDesc.trim() });
        onNotify(`Đã thêm danh mục "${trimmed}" thành công`, 'success');
      }
      setCatModalOpen(false);
      await onRefresh();
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Không thể lưu danh mục');
    } finally {
      setCatSaving(false);
    }
  };

  const handleConfirmDeleteCat = async () => {
    if (!deleteCatTarget) return;
    try {
      await api.deleteCategory(deleteCatTarget.id);
      setSelectedCategoryIds((prev) => prev.filter((id) => id !== deleteCatTarget.id));
      onNotify(`Đã xóa danh mục "${deleteCatTarget.name}"`, 'success');
      setDeleteCatTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Xóa danh mục thất bại', 'error');
    }
  };

  const openCreateAccount = () => {
    setAccUid(`1000${Math.floor(10000000000 + Math.random() * 89999999999)}`);
    setAccName('');
    setAccCategoryId(selectedCategoryIds[0] ?? categories[0]?.id ?? '');
    setAccMode('sandbox');
    setAccToken('');
    setAccNote('');
    setAccError('');
    setAccModalOpen(true);
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accUid.trim() || !accName.trim() || !accCategoryId) {
      setAccError('Vui lòng điền đầy đủ UID, tên tài khoản và danh mục');
      return;
    }
    setAccSaving(true);
    setAccError('');
    try {
      await api.createAccount({
        uid: accUid.trim(),
        name: accName.trim(),
        categoryId: accCategoryId,
        mode: accMode,
        accessToken: accToken.trim(),
        note: accNote.trim(),
      });
      setAccModalOpen(false);
      onNotify(`Đã thêm tài khoản "${accName.trim()}"`, 'success');
      await onRefresh();
    } catch (err) {
      setAccError(err instanceof Error ? err.message : 'Không thể thêm tài khoản');
    } finally {
      setAccSaving(false);
    }
  };

  const handleConfirmDeleteAcc = async () => {
    if (!deleteAccTarget) return;
    try {
      await api.deleteAccount(deleteAccTarget.id);
      setSelectedAccountIds((prev) => prev.filter((id) => id !== deleteAccTarget.id));
      onNotify(`Đã xóa tài khoản "${deleteAccTarget.name}"`, 'success');
      setDeleteAccTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Xóa tài khoản thất bại', 'error');
    }
  };

  const handleToggleAllCategories = (checked: boolean) => {
    if (checked) {
      setSelectedCategoryIds([]);
    } else if (categories[0]) {
      setSelectedCategoryIds([categories[0].id]);
    }
  };

  const handleToggleCategory = (id: string, checked: boolean) => {
    setSelectedCategoryIds((prev) => {
      if (checked) {
        return prev.includes(id) ? prev : [...prev, id];
      }
      return prev.filter((item) => item !== id);
    });
  };

  const allAccSelected =
    filteredAccounts.length > 0 &&
    filteredAccounts.every((a) => selectedAccountIds.includes(a.id));
  const someAccSelected =
    !allAccSelected && filteredAccounts.some((a) => selectedAccountIds.includes(a.id));

  const handleToggleAllAccounts = (checked: boolean) => {
    if (checked) {
      setSelectedAccountIds(filteredAccounts.map((a) => a.id));
    } else {
      setSelectedAccountIds([]);
    }
  };

  const handleStartCheckAccounts = async () => {
    try {
      const targetIds =
        selectedAccountIds.length > 0 ? selectedAccountIds : filteredAccounts.map((a) => a.id);
      await api.startCheckAccounts(targetIds);
      onNotify('Bắt đầu hành động thành công', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể kiểm tra tài khoản', 'error');
    }
  };

  const handleStopCheckAccounts = async () => {
    if (!activeCheckJob) return;
    await api.stopJob(activeCheckJob.id);
    onNotify('Đang dừng kiểm tra tài khoản...', 'info');
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left Panel: Quản lý danh mục (Matches frame_05.png) */}
      <section className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-4">
        <div className="border-b border-slate-200 p-4">
          <h2 className="text-base font-semibold text-slate-900 text-balance">Quản lý danh mục</h2>
          <div className="mt-3 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={catSearchInput}
                onChange={(e) => {
                  setCatSearchInput(e.target.value);
                  if (!e.target.value.trim()) setCatSearch('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setCatSearch(catSearchInput);
                }}
                placeholder="Nhấn Enter để tìm kiếm"
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <AppTooltip content="Thêm danh mục">
              <button
                type="button"
                onClick={openCreateCategory}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition-colors duration-150 hover:bg-blue-700"
              >
                <Plus className="size-4" />
                <span>Thêm</span>
              </button>
            </AppTooltip>
          </div>
        </div>

        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto p-2">
          {/* "Tất cả" row */}
          <label className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 hover:bg-slate-50">
            <span className="flex items-center gap-2.5 text-sm font-medium text-slate-800">
              <AppCheckbox
                checked={allCategoriesChecked}
                onCheckedChange={handleToggleAllCategories}
                ariaLabel="Chọn tất cả danh mục"
              />
              <span>Tất cả</span>
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 tabular-nums">
              {accounts.length}
            </span>
          </label>

          {visibleCategories.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <FolderPlus className="mx-auto size-8 text-slate-300" />
              <p className="mt-2 text-sm text-slate-500">Chưa tìm thấy danh mục phù hợp</p>
              <button
                type="button"
                onClick={openCreateCategory}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Plus className="size-3.5" />
                Tạo danh mục đầu tiên
              </button>
            </div>
          ) : (
            visibleCategories.map((cat) => {
              const isChecked = selectedCategoryIds.includes(cat.id);
              return (
                <div
                  key={cat.id}
                  className={cn(
                    'flex items-center justify-between rounded-lg px-3 py-2.5 transition-colors duration-150',
                    isChecked ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  )}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                    <AppCheckbox
                      checked={isChecked}
                      onCheckedChange={(val) => handleToggleCategory(cat.id, val)}
                      ariaLabel={`Chọn danh mục ${cat.name}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-800">{cat.name}</p>
                      <p className="truncate text-xs text-slate-500 tabular-nums">
                        {cat.accountCount} tài khoản • {cat.pageCount} Page
                      </p>
                    </div>
                  </label>

                  <DropdownMenu.Root>
                    <DropdownMenu.Trigger asChild>
                      <button
                        type="button"
                        aria-label={`Tùy chọn danh mục ${cat.name}`}
                        className="inline-flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                      >
                        <MoreVertical className="size-4" />
                      </button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content
                        align="end"
                        sideOffset={4}
                        className="z-50 min-w-36 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
                      >
                        <DropdownMenu.Item
                          onSelect={() => openEditCategory(cat)}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-slate-700 outline-none hover:bg-slate-100"
                        >
                          <Pencil className="size-3.5 text-slate-500" />
                          <span>Đổi tên</span>
                        </DropdownMenu.Item>
                        <DropdownMenu.Item
                          onSelect={() => setDeleteCatTarget(cat)}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-red-600 outline-none hover:bg-red-50"
                        >
                          <Trash2 className="size-3.5" />
                          <span>Xóa danh mục</span>
                        </DropdownMenu.Item>
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Right Panel: Quản lý tài khoản theo danh mục */}
      <section className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 text-balance">
              Danh sách tài khoản quản trị
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 text-pretty">
              Gắn tài khoản vào danh mục để lọc nhanh ở Bước 2 (Quét Page) và theo dõi tình trạng Live/Die.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openCreateAccount}
              disabled={categories.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50"
            >
              <UserPlus className="size-4" />
              <span>Thêm tài khoản</span>
            </button>
            <StartStopButton
              running={Boolean(activeCheckJob)}
              onStart={handleStartCheckAccounts}
              onStop={handleStopCheckAccounts}
              startLabel="Kiểm tra Live/Die"
              stopLabel="Dừng kiểm tra"
            />
          </div>
        </div>

        {/* Toolbar & Live Stats */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-4 text-sm tabular-nums">
            <span className="font-medium text-slate-700">
              Tổng số: <strong className="text-blue-600">{stats.total}</strong>
            </span>
            <span className="font-medium text-slate-700">
              Live: <strong className="text-emerald-600">{stats.live}</strong>
            </span>
            <span className="font-medium text-slate-700">
              Die: <strong className="text-red-600">{stats.die}</strong>
            </span>
            <span className="font-medium text-slate-700">
              Đã chọn: <strong className="text-slate-900">{stats.selected}</strong>
            </span>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={accSearch}
              onChange={(e) => setAccSearch(e.target.value)}
              placeholder="Tìm UID, tên tài khoản..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>

        {/* Accounts Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="w-10 px-4 py-3">
                  <AppCheckbox
                    checked={allAccSelected ? true : someAccSelected ? 'indeterminate' : false}
                    onCheckedChange={handleToggleAllAccounts}
                    ariaLabel="Chọn tất cả tài khoản"
                  />
                </th>
                <th className="px-3 py-3">UID</th>
                <th className="px-3 py-3">Tên tài khoản</th>
                <th className="px-3 py-3">Danh mục</th>
                <th className="px-3 py-3 text-center">Trạng thái</th>
                <th className="px-3 py-3 text-right">Số page</th>
                <th className="px-3 py-3">Chế độ</th>
                <th className="px-3 py-3">Cập nhật</th>
                <th className="w-14 px-3 py-3 text-right">Xóa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-500">
                    Chưa có tài khoản nào trong danh mục đã chọn.
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => {
                  const checked = selectedAccountIds.includes(acc.id);
                  return (
                    <tr
                      key={acc.id}
                      className={cn(
                        'transition-colors duration-100',
                        checked ? 'bg-blue-50/50' : 'hover:bg-slate-50'
                      )}
                    >
                      <td className="px-4 py-2.5">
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
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-600 tabular-nums">
                        {acc.uid}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-900">
                        <div>{acc.name}</div>
                        {acc.note && <div className="text-xs font-normal text-slate-500">{acc.note}</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {acc.categoryName}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold',
                            acc.status === 'live'
                              ? 'bg-emerald-50 text-emerald-700'
                              : acc.status === 'die'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-amber-50 text-amber-700'
                          )}
                        >
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              acc.status === 'live'
                                ? 'bg-emerald-500'
                                : acc.status === 'die'
                                  ? 'bg-red-500'
                                  : 'bg-amber-500'
                            )}
                          />
                          {acc.status === 'live' ? 'Live' : acc.status === 'die' ? 'Die' : 'Chưa check'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-slate-800 tabular-nums">
                        {acc.pageCount}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1 text-xs text-slate-600">
                          <ShieldCheck className="size-3.5 text-blue-500" />
                          {acc.mode === 'graph_api' ? 'Graph API' : 'Sandbox'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-500 tabular-nums">
                        {formatDateTime(acc.lastCheckedAt)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          aria-label={`Xóa tài khoản ${acc.name}`}
                          onClick={() => setDeleteAccTarget(acc)}
                          className="inline-flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-auto flex items-center justify-between border-t border-slate-200 bg-slate-50/50 px-4 py-3">
          <span className="text-xs text-slate-500">
            Mẹo: Sau khi tạo danh mục và gán tài khoản, chuyển sang Bước 2 để quét danh sách Page.
          </span>
          <button
            type="button"
            onClick={onGoNextStep}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <span>Tiếp tục Bước 2: Quét Page</span>
            <ArrowRight className="size-3.5" />
          </button>
        </div>
      </section>

      {/* Modal Thêm / Sửa danh mục (Matches frame_11.png!) */}
      <AppDialog
        open={catModalOpen}
        onOpenChange={setCatModalOpen}
        title={editingCat ? 'Đổi tên danh mục' : 'Thêm danh mục'}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveCategory} className="space-y-4">
          <div>
            <label htmlFor="cat-name-input" className="block text-sm font-medium text-slate-700">
              Tên danh mục <span className="text-red-500">*</span>
            </label>
            <input
              id="cat-name-input"
              type="text"
              autoFocus
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Ví dụ: TK 25.9"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label htmlFor="cat-desc-input" className="block text-sm font-medium text-slate-700">
              Ghi chú (tùy chọn)
            </label>
            <input
              id="cat-desc-input"
              type="text"
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              placeholder="Mô tả mục đích sử dụng danh mục"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          {catError && <p className="text-xs font-medium text-red-600">{catError}</p>}

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={catSaving}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {catSaving ? 'Đang lưu...' : editingCat ? 'Lưu' : 'Thêm'}
            </button>
          </div>
        </form>
      </AppDialog>

      {/* Modal Thêm tài khoản */}
      <AppDialog
        open={accModalOpen}
        onOpenChange={setAccModalOpen}
        title="Thêm tài khoản quản trị"
        description="Hỗ trợ chế độ Sandbox mô phỏng hoặc kết nối Meta Graph API v21.0 bằng Access Token."
      >
        <form onSubmit={handleCreateAccount} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="acc-uid" className="block text-sm font-medium text-slate-700">
                UID tài khoản <span className="text-red-500">*</span>
              </label>
              <input
                id="acc-uid"
                type="text"
                value={accUid}
                onChange={(e) => setAccUid(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label htmlFor="acc-name" className="block text-sm font-medium text-slate-700">
                Tên hiển thị <span className="text-red-500">*</span>
              </label>
              <input
                id="acc-name"
                type="text"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="Nguyễn Văn A"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="acc-cat" className="block text-sm font-medium text-slate-700">
                Danh mục <span className="text-red-500">*</span>
              </label>
              <select
                id="acc-cat"
                value={accCategoryId}
                onChange={(e) => setAccCategoryId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="acc-mode" className="block text-sm font-medium text-slate-700">
                Chế độ kết nối
              </label>
              <select
                id="acc-mode"
                value={accMode}
                onChange={(e) => setAccMode(e.target.value as ExecutionMode)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="sandbox">Sandbox (Mô phỏng nhanh)</option>
                <option value="graph_api">Meta Graph API (Live Token)</option>
              </select>
            </div>
          </div>

          {accMode === 'graph_api' && (
            <div>
              <label htmlFor="acc-token" className="block text-sm font-medium text-slate-700">
                Meta User Access Token
              </label>
              <input
                id="acc-token"
                type="password"
                value={accToken}
                onChange={(e) => setAccToken(e.target.value)}
                placeholder="EAAG..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          )}

          <div>
            <label htmlFor="acc-note" className="block text-sm font-medium text-slate-700">
              Ghi chú
            </label>
            <input
              id="acc-note"
              type="text"
              value={accNote}
              onChange={(e) => setAccNote(e.target.value)}
              placeholder="Nhóm chiến dịch hoặc ghi chú nội bộ"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          {accError && <p className="text-xs font-medium text-red-600">{accError}</p>}

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setAccModalOpen(false)}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={accSaving}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {accSaving ? 'Đang thêm...' : 'Thêm tài khoản'}
            </button>
          </div>
        </form>
      </AppDialog>

      {/* AlertDialogs for destructive actions */}
      <ConfirmAlertDialog
        open={Boolean(deleteCatTarget)}
        onOpenChange={(o) => !o && setDeleteCatTarget(null)}
        title="Xác nhận xóa danh mục"
        description={`Xóa danh mục "${deleteCatTarget?.name ?? ''}" sẽ xóa luôn các tài khoản và Page thuộc danh mục này. Hành động không thể hoàn tác.`}
        confirmLabel="Xóa danh mục"
        onConfirm={handleConfirmDeleteCat}
      />

      <ConfirmAlertDialog
        open={Boolean(deleteAccTarget)}
        onOpenChange={(o) => !o && setDeleteAccTarget(null)}
        title="Xác nhận xóa tài khoản"
        description={`Bạn có chắc muốn xóa tài khoản "${deleteAccTarget?.name ?? ''}" (UID: ${deleteAccTarget?.uid ?? ''}) cùng toàn bộ Page thuộc tài khoản này?`}
        confirmLabel="Xóa tài khoản"
        onConfirm={handleConfirmDeleteAcc}
      />
    </div>
  );
}
