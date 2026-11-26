import React, { useMemo, useState } from 'react';
import { FileText, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { PostTemplate } from '@shared/types';
import { countSpintaxVariations, resolveSpintax } from '@shared/spintax';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { AppDialog, ConfirmAlertDialog } from './ui/Primitives';

interface ContentLibraryViewProps {
  templates: PostTemplate[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function ContentLibraryView({
  templates,
  onRefresh,
  onNotify,
}: ContentLibraryViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PostTemplate | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [categoryTag, setCategoryTag] = useState('Chung');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [previewTick, setPreviewTick] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<PostTemplate | null>(null);

  const previewText = useMemo(() => {
    void previewTick;
    return resolveSpintax(content);
  }, [content, previewTick]);

  const variationCount = useMemo(() => countSpintaxVariations(content), [content]);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setContent('{Xin chào|Chào anh/chị} cả nhà!\n\n');
    setMediaUrl('');
    setLinkUrl('');
    setCategoryTag('Bán hàng');
    setError('');
    setModalOpen(true);
  };

  const openEdit = (tpl: PostTemplate) => {
    setEditing(tpl);
    setTitle(tpl.title);
    setContent(tpl.content);
    setMediaUrl(tpl.mediaUrl);
    setLinkUrl(tpl.linkUrl);
    setCategoryTag(tpl.categoryTag);
    setError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      setError('Tiêu đề và nội dung bài viết là bắt buộc');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        title: title.trim(),
        content: content.trim(),
        mediaUrl: mediaUrl.trim(),
        linkUrl: linkUrl.trim(),
        categoryTag: categoryTag.trim() || 'Chung',
      };
      if (editing) {
        await api.updateTemplate(editing.id, payload);
        onNotify('Đã cập nhật mẫu nội dung', 'success');
      } else {
        await api.createTemplate(payload);
        onNotify('Đã thêm mẫu nội dung mới', 'success');
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu mẫu bài viết');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await api.deleteTemplate(deleteTarget.id);
    setDeleteTarget(null);
    await onRefresh();
    onNotify('Đã xóa mẫu bài viết', 'info');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <h2 className="text-base font-semibold text-slate-900 text-balance">Kho nội dung bài viết</h2>
          <p className="mt-0.5 text-xs text-slate-500 text-pretty">
            Soạn sẵn kịch bản bài đăng có hỗ trợ Spintax <code>{'{biến thể 1|biến thể 2}'}</code> để tự động đa dạng nội dung khi đăng nhóm ở Bước 4.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          <Plus className="size-4" />
          <span>Tạo mẫu bài viết</span>
        </button>
      </div>

      {templates.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <FileText className="mx-auto size-10 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-700">Chưa có mẫu bài viết nào</p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Plus className="size-3.5" />
            Tạo mẫu đầu tiên
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((tpl) => (
            <article
              key={tpl.id}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="inline-flex rounded bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                    {tpl.categoryTag}
                  </span>
                  <h3 className="mt-1.5 truncate text-sm font-semibold text-slate-900">{tpl.title}</h3>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Sửa mẫu ${tpl.title}`}
                    onClick={() => openEdit(tpl)}
                    className="inline-flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Xóa mẫu ${tpl.title}`}
                    onClick={() => setDeleteTarget(tpl)}
                    className="inline-flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>

              <p className="mt-3 flex-1 whitespace-pre-line text-xs text-slate-600 line-clamp-5">
                {tpl.content}
              </p>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500 tabular-nums">
                <span>{countSpintaxVariations(tpl.content)} biến thể Spintax</span>
                <span>{formatDateTime(tpl.updatedAt)}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      <AppDialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editing ? 'Chỉnh sửa mẫu bài viết' : 'Tạo mẫu bài viết mới'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="tpl-title" className="block text-sm font-medium text-slate-700">
                Tiêu đề mẫu <span className="text-red-500">*</span>
              </label>
              <input
                id="tpl-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Giới thiệu sản phẩm mới"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label htmlFor="tpl-tag" className="block text-sm font-medium text-slate-700">
                Nhóm chủ đề
              </label>
              <input
                id="tpl-tag"
                type="text"
                value={categoryTag}
                onChange={(e) => setCategoryTag(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="tpl-content" className="block text-sm font-medium text-slate-700">
                Nội dung bài viết (hỗ trợ Spintax) <span className="text-red-500">*</span>
              </label>
              <span className="text-xs font-medium text-blue-600 tabular-nums">
                {variationCount} biến thể
              </span>
            </div>
            <textarea
              id="tpl-content"
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          {previewText && (
            <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-blue-900">Xem trước kết quả Spintax</span>
                <button
                  type="button"
                  onClick={() => setPreviewTick((n) => n + 1)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                >
                  <RefreshCw className="size-3" />
                  Thử lại
                </button>
              </div>
              <p className="mt-1.5 whitespace-pre-line text-xs text-slate-700">{previewText}</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="tpl-link" className="block text-sm font-medium text-slate-700">
                Đường dẫn đính kèm (tùy chọn)
              </label>
              <input
                id="tpl-link"
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="tpl-media" className="block text-sm font-medium text-slate-700">
                URL hình ảnh (tùy chọn)
              </label>
              <input
                id="tpl-media"
                type="url"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Thêm mẫu'}
            </button>
          </div>
        </form>
      </AppDialog>

      <ConfirmAlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Xóa mẫu bài viết?"
        description={`Bạn có chắc muốn xóa mẫu "${deleteTarget?.title ?? ''}" khỏi kho nội dung?`}
        confirmLabel="Xóa mẫu"
        onConfirm={handleDelete}
      />
    </div>
  );
}
