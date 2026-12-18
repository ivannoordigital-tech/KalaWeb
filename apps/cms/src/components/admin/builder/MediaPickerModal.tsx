'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, Upload, Search, Image as ImageIcon, Check, Loader2 } from 'lucide-react';
import { useFocusTrap } from './useFocusTrap';
import { buildMediaQuery } from '../../../lib/mediaQuery';
import { MEDIA_FOLDER_OPTIONS } from '../../../lib/mediaFolders';

export interface MediaItem {
  id: string | number;
  url?: string;
  filename?: string;
  alt?: string;
  folder?: string;
  sizes?: {
    thumbnail?: {
      url?: string;
    };
  };
}

interface MediaPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (media: MediaItem) => void;
  currentMediaId?: string | number | null;
}

const PAGE_LIMIT = 30;

function folderLabel(value?: string): string {
  if (!value) return 'Tanpa folder';
  return MEDIA_FOLDER_OPTIONS.find((o) => o.value === value)?.label || value;
}

export const MediaPickerModal: React.FC<MediaPickerModalProps> = ({
  isOpen,
  onClose,
  onSelect,
  currentMediaId,
}) => {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [folder, setFolder] = useState('');
  const [page, setPage] = useState(1);
  const [totalDocs, setTotalDocs] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedItem, setSelectedItem] = useState<MediaItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploadAlt, setUploadAlt] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useFocusTrap(dialogRef, isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Debounce 300ms untuk searchInput.
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, isOpen]);

  // Reset page 1 saat query/folder berubah.
  useEffect(() => {
    if (!isOpen) return;
    setPage(1);
  }, [debouncedQuery, folder, isOpen]);

  const fetchMedia = useCallback(
    async (args: { query: string; folder: string; page: number; append: boolean }) => {
      const requestId = ++requestIdRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (args.append) setLoadingMore(true);
      else setIsLoading(true);
      setError(null);

      try {
        const qs = buildMediaQuery({
          query: args.query,
          folder: args.folder,
          page: args.page,
          limit: PAGE_LIMIT,
        });
        const res = await fetch(`/api/media?${qs}`, {
          credentials: 'include',
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal memuat pustaka media`);
        const data = await res.json();
        if (requestId !== requestIdRef.current) return;

        const docs: MediaItem[] = Array.isArray(data?.docs) ? data.docs : [];
        setTotalDocs(Number(data?.totalDocs || 0));
        setItems((prev) => {
          if (!args.append) return docs;
          const seen = new Set(prev.map((d) => String(d.id)));
          const merged = [...prev];
          for (const d of docs) {
            const key = String(d.id);
            if (!seen.has(key)) {
              seen.add(key);
              merged.push(d);
            }
          }
          return merged;
        });
      } catch (err) {
        if ((err as any)?.name === 'AbortError') return;
        if (requestId !== requestIdRef.current) return;
        setError((err as Error).message);
        if (!args.append) {
          setItems([]);
          setTotalDocs(0);
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setIsLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [],
  );

  // Load saat modal dibuka / filter/page berubah.
  useEffect(() => {
    if (!isOpen) return;
    void fetchMedia({ query: debouncedQuery, folder, page, append: page > 1 });
  }, [isOpen, debouncedQuery, folder, page, fetchMedia]);

  // Reset state saat modal ditutup.
  useEffect(() => {
    if (isOpen) return;
    abortRef.current?.abort();
    setSearchInput('');
    setDebouncedQuery('');
    setFolder('');
    setPage(1);
    setItems([]);
    setTotalDocs(0);
    setError(null);
    setSelectedItem(null);
    setLoadingMore(false);
    setIsLoading(false);
  }, [isOpen]);

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPendingFile(file);
    setUploadAlt('');
    setError(null);
    e.target.value = '';
  };

  const cancelPendingUpload = () => {
    setPendingFile(null);
    setUploadAlt('');
    setError(null);
  };

  const handleUpload = async () => {
    if (!pendingFile) return;

    const alt = uploadAlt.trim();
    if (!alt) {
      setError('Alt text wajib diisi agar gambar dapat diakses pembaca layar. Jelaskan isi gambar, bukan nama file.');
      return;
    }

    setIsUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', pendingFile);
      // Payload multipart upload membaca field non-file dari `_payload`,
      // bukan dari key form langsung.
      formData.append('_payload', JSON.stringify({ alt }));

      const res = await fetch('/api/media', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.errors?.[0]?.message || 'Gagal mengunggah media');
      }

      const newMedia = await res.json();
      const doc = newMedia.doc as MediaItem | undefined;
      if (doc) {
        setItems((prev) => [doc, ...prev.filter((p) => String(p.id) !== String(doc.id))]);
        setSelectedItem(doc);
        setTotalDocs((n) => n + 1);
      }
      setPendingFile(null);
      setUploadAlt('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsUploading(false);
    }
  };

  if (!isOpen) return null;

  const hasActiveFilter = Boolean(debouncedQuery || folder);
  const canLoadMore = items.length < totalDocs && !isLoading;

  return (
    <div
      className="fixed inset-0 z-[100000] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 transition-opacity duration-150"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="kala-media-picker-title"
        className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-3xl flex flex-col max-h-[85vh] overflow-hidden"
      >
        {/* Header */}
        <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div>
            <h3 id="kala-media-picker-title" className="font-bold text-sm text-slate-800">Pilih Media / Foto</h3>
            <p className="text-xs text-slate-500">Pilih dari pustaka media atau unggah foto baru</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pemilih media"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Toolbar */}
        <div className="p-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
          <div className="flex items-center gap-2 flex-1 min-w-[260px] flex-wrap">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    // Enter flush: langsung terapkan query (tanpa menunggu debounce).
                    setDebouncedQuery(searchInput.trim());
                    setPage(1);
                  }
                }}
                placeholder="Cari alt, nama file, atau tag…"
                aria-label="Cari media berdasarkan alt, nama file, atau tag"
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:border-teal-500 focus:ring-1 focus:ring-teal-500 outline-none"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <span className="sr-only">Filter folder</span>
              <select
                value={folder}
                onChange={(e) => {
                  setFolder(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter folder media"
                className="py-1.5 px-2 text-xs rounded-lg border border-slate-300 bg-white focus:border-teal-500 focus:ring-1 focus:ring-teal-500 outline-none"
              >
                <option value="">Semua folder</option>
                {MEDIA_FOLDER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex items-center gap-1.5 py-1.5 px-3 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold cursor-pointer transition-colors shadow-sm">
            {isUploading ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Upload size={14} />
            )}
            <span>{isUploading ? 'Mengunggah...' : 'Unggah Foto'}</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileSelected}
              disabled={isUploading}
              className="hidden"
            />
          </label>
        </div>

        {pendingFile && (
          <div className="p-3 border-b border-slate-200 bg-amber-50/70 space-y-2">
            <p className="text-xs font-semibold text-slate-800">
              Unggah: <span className="font-normal">{pendingFile.name}</span>
            </p>
            <label className="block text-xs font-semibold text-slate-700" htmlFor="kala-media-upload-alt">
              Alt text (wajib)
            </label>
            <input
              id="kala-media-upload-alt"
              type="text"
              value={uploadAlt}
              onChange={(event) => setUploadAlt(event.target.value)}
              placeholder="Contoh: Bidan memijat lembut bayi newborn di matras klinik"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-500 focus:ring-1 focus:ring-teal-500 outline-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleUpload()}
                disabled={isUploading || !uploadAlt.trim()}
                className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-40"
              >
                {isUploading ? 'Mengunggah...' : 'Unggah dengan Alt Text'}
              </button>
              <button
                type="button"
                onClick={cancelPendingUpload}
                disabled={isUploading}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Batal
              </button>
            </div>
          </div>
        )}

        {/* Media Grid */}
        <div className="flex-1 overflow-y-auto p-4 bg-slate-50">
          {error && (
            <div className="mb-3 p-3 bg-red-50 text-red-700 text-xs rounded-lg border border-red-200">
              {error}
            </div>
          )}

          {isLoading ? (
            <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-2">
              <Loader2 size={24} className="animate-spin text-teal-600" />
              <span className="text-xs">Memuat pustaka foto...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="py-20 text-center text-slate-400">
              <ImageIcon size={32} className="mx-auto mb-2 opacity-50" />
              <p className="text-xs font-medium">
                {hasActiveFilter ? 'Tidak ada media yang cocok dengan filter' : 'Belum ada media ditemukan'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {hasActiveFilter
                  ? 'Coba ubah kata kunci atau folder.'
                  : 'Unggah foto baru menggunakan tombol di atas'}
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
                {items.map((item) => {
                  const isSelected = selectedItem?.id === item.id || currentMediaId === item.id;
                  const thumbUrl = item.sizes?.thumbnail?.url || item.url;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      className={`group relative aspect-square rounded-lg overflow-hidden border-2 transition-all bg-white text-left ${
                        isSelected
                          ? 'border-teal-600 ring-2 ring-teal-500/30'
                          : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={item.alt || item.filename || 'Media'}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400">
                          <ImageIcon size={20} />
                        </div>
                      )}

                      {isSelected && (
                        <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-teal-600 text-white flex items-center justify-center shadow-sm">
                          <Check size={14} strokeWidth={3} />
                        </div>
                      )}

                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent p-1.5 opacity-100">
                        <p className="text-xs text-white font-medium truncate">
                          {item.alt || item.filename || 'Foto'}
                        </p>
                        <p className="text-xs text-white/80 truncate">{folderLabel(item.folder)}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
              {canLoadMore && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setPage((p) => p + 1)}
                    disabled={loadingMore}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {loadingMore ? 'Memuat…' : 'Muat lebih banyak'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-200 bg-white flex items-center justify-between">
          <div className="text-xs text-slate-500 truncate max-w-[50%]">
            {selectedItem ? (
              <span>Terpilih: <strong>{selectedItem.alt || selectedItem.filename}</strong></span>
            ) : (
              <span>Pilih foto untuk melanjutkan</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="py-1.5 px-3 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-lg transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                if (selectedItem) {
                  onSelect(selectedItem);
                  onClose();
                }
              }}
              disabled={!selectedItem}
              className="py-1.5 px-4 bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white rounded-lg text-xs font-bold transition-colors shadow-sm"
            >
              Gunakan Foto Ini
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
