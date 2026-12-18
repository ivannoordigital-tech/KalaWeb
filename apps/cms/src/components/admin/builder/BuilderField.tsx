'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useForm, useFormFields, useDocumentInfo, useFormModified, useAuth } from '@payloadcms/ui';
import {
  Undo2,
  Redo2,
  X,
  Sparkles,
  Layers,
  Sliders,
  ExternalLink,
  Save,
  Rocket,
  Loader2,
  HelpCircle,
  Eye,
  PenLine,
} from 'lucide-react';
import { ScheduleBadge } from '../ScheduleBadge';
import type { ScheduledEvent } from '../../../lib/scheduleDisplay';
import { SectionTree } from './SectionTree';
import { SectionSettings } from './SectionSettings';
import { AddSectionMenu } from './AddSectionMenu';
import { PreviewFrame } from './PreviewFrame';
import { useBuilderLayout, type LayoutBlock } from './useBuilderLayout';
import { useBuilderHistory } from './useBuilderHistory';
import { useBuilderSave } from './useBuilderSave';
import { BuilderValidationBanner } from './BuilderValidationBanner';
import { useFocusTrap } from './useFocusTrap';
import { BuilderErrorBoundary } from './BuilderErrorBoundary';
import { isTechnicalRole } from '../../../access/roles';

const ONBOARDING_KEY = 'kala-builder-onboarding-v1';

const ONBOARDING_STEPS = [
  {
    title: 'Ini daftar bagian halaman',
    description:
      'Setiap kotak di panel kiri adalah satu bagian halaman. Urutannya bisa digeser dengan ikon titik-titik.',
  },
  {
    title: 'Klik bagian untuk mengedit',
    description:
      'Bagian berkolom punya tanda panah untuk membuka isi kolom. Klik teks/gambar di dalamnya untuk mengedit.',
  },
  {
    title: 'Simpan Draf dulu, Terbitkan jika siap',
    description:
      'Simpan Draf tidak menayangkan halaman. Terbitkan akan langsung menampilkan halaman di website.',
  },
];

export const BuilderField: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [showPublishConfirm, setShowPublishConfirm] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [mobileView, setMobileView] = useState<'editor' | 'preview'>('editor');
  const [selectedNested, setSelectedNested] = useState<{ column: number; index: number } | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState(0);
  const portalRef = useRef<HTMLDivElement>(null);
  const confirmDialogRef = useRef<HTMLDivElement>(null);
  const publishDialogRef = useRef<HTMLDivElement>(null);
  const helpDialogRef = useRef<HTMLDivElement>(null);
  const onboardingDialogRef = useRef<HTMLDivElement>(null);

  const { user } = useAuth();
  const canUseAdvanced = isTechnicalRole((user as any)?.role);

  const { dispatchFields, setModified } = useForm();
  const docInfo = useDocumentInfo();
  const modified = useFormModified();
  const {
    save,
    isSaving,
    intent: saveIntent,
    error: saveError,
    lastSavedAt,
    canSave,
    canPublish,
  } = useBuilderSave();

  useFocusTrap(
    portalRef,
    isOpen && !showCloseConfirm && !showPublishConfirm && !showHelp && !showOnboarding && !isAddMenuOpen,
  );
  useFocusTrap(confirmDialogRef, showCloseConfirm);
  useFocusTrap(publishDialogRef, showPublishConfirm);
  useFocusTrap(helpDialogRef, showHelp);
  useFocusTrap(onboardingDialogRef, showOnboarding);

  // Tampilkan panduan 3 langkah sekali per browser.
  useEffect(() => {
    if (!isOpen) return;
    try {
      if (window.localStorage.getItem(ONBOARDING_KEY) !== '1') {
        setOnboardingStep(0);
        setShowOnboarding(true);
      }
    } catch {
      // localStorage bisa diblokir; abaikan dan jangan tampilkan onboarding.
    }
  }, [isOpen]);

  const dismissOnboarding = useCallback(() => {
    setShowOnboarding(false);
    try {
      window.localStorage.setItem(ONBOARDING_KEY, '1');
    } catch {
      // abaikan
    }
  }, []);

  // Read current layout from Payload Form State
  const rawLayout = useFormFields(([fields]) => fields?.layout?.value);
  const title = (useFormFields(([fields]) => fields?.title?.value) as string) || 'Halaman Baru';
  const slug = (useFormFields(([fields]) => fields?.slug?.value) as string) || '';
  const status = (useFormFields(([fields]) => fields?._status?.value) as string) || 'draft';
  const [pendingEvent, setPendingEvent] = useState<ScheduledEvent | null>(null);

  useEffect(() => {
    const docId = (docInfo as any)?.id
    if (docId === null || docId === undefined || docId === '') {
      setPendingEvent(null)
      return
    }
    const controller = new AbortController()
    const load = async () => {
      try {
        const res = await fetch(
          `/api/schedule-status?collection=pages&ids=${encodeURIComponent(String(docId))}`,
          { credentials: 'include', signal: controller.signal },
        )
        if (!res.ok) {
          if (!controller.signal.aborted) setPendingEvent(null)
          return
        }
        const json: any = await res.json().catch(() => null)
        const events: ScheduledEvent[] = Array.isArray(json?.events) ? json.events : []
        if (!controller.signal.aborted) setPendingEvent(events[0] || null)
      } catch {
        if (!controller.signal.aborted) setPendingEvent(null)
      }
    }
    void load()
    return () => controller.abort()
  }, [(docInfo as any)?.id, status, lastSavedAt]);

  const layout: LayoutBlock[] = useMemo(() => {
    return Array.isArray(rawLayout) ? (rawLayout as LayoutBlock[]) : [];
  }, [rawLayout]);

  // Synchronize state back to Payload Form State
  const updatePayloadLayout = useCallback(
    (newLayout: LayoutBlock[]) => {
      setModified(true);
      dispatchFields({
        type: 'UPDATE',
        path: 'layout',
        value: newLayout,
      });
    },
    [dispatchFields, setModified],
  );

  // Undo / Redo history
  const { canUndo, canRedo, pushSnapshot, undo, redo, resetHistory } =
    useBuilderHistory<LayoutBlock[]>(layout, (restoredLayout) => {
      setModified(true);
      dispatchFields({
        type: 'UPDATE',
        path: 'layout',
        value: restoredLayout,
      });
    });

  // Reset history when document is saved in Payload
  const lastUpdateTime = (docInfo as any)?.lastUpdateTime;
  useEffect(() => {
    if (docInfo?.id) {
      resetHistory();
    }
  }, [docInfo?.id, lastUpdateTime, resetHistory]);

  // Lock body scroll when modal is open
  useEffect(() => {
    if (isOpen && typeof document !== 'undefined') {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isOpen]);

  // Layout mutation methods
  const {
    addSection,
    removeSection,
    duplicateSection,
    toggleDisabled,
    updateSection,
    reorderSections,
    addInnerItem,
    removeInnerItem,
    updateInnerItem,
    applyTemplate,
  } = useBuilderLayout(layout, updatePayloadLayout, pushSnapshot);

  const selectedBlock = useMemo(() => {
    if (!selectedSectionId) return null;
    return layout.find((b) => (b.id || b.blockType) === selectedSectionId) || null;
  }, [layout, selectedSectionId]);

  // Keyboard shortcut listener (Ctrl/Cmd+S, Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Escape)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        if (!isSaving && canSave) void save('draft');
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          if (canRedo) redo(layout);
        } else {
          if (canUndo) undo(layout);
        }
      } else if (e.key === 'Escape') {
        if (isAddMenuOpen) {
          setIsAddMenuOpen(false);
        } else if (showPublishConfirm) {
          setShowPublishConfirm(false);
        } else if (showHelp) {
          setShowHelp(false);
        } else if (showOnboarding) {
          dismissOnboarding();
        } else if (showCloseConfirm) {
          setShowCloseConfirm(false);
        } else if (selectedSectionId) {
          setSelectedSectionId(null);
        } else if (modified) {
          setShowCloseConfirm(true);
        } else {
          setIsOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    isAddMenuOpen,
    showCloseConfirm,
    showPublishConfirm,
    showHelp,
    showOnboarding,
    selectedSectionId,
    canUndo,
    canRedo,
    undo,
    redo,
    layout,
    isSaving,
    canSave,
    save,
    modified,
    dismissOnboarding,
  ]);

  const collectionSlug = (docInfo?.collectionSlug as 'landing-pages' | 'pages') || 'landing-pages';

  // Card displayed inside native Payload edit form
  const inFormCard = (
    <div
      className="kala-builder-in-card my-4 p-5 rounded-xl border border-teal-200 bg-gradient-to-r from-teal-50/80 via-white to-amber-50/50 shadow-sm"
      style={{
        margin: '1.25rem 0',
        padding: '1.25rem',
        borderRadius: '0.75rem',
        border: '1px solid #99f6e4',
        background: 'linear-gradient(to right, rgba(240, 253, 250, 0.8), #ffffff, rgba(254, 243, 199, 0.4))',
        boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
      }}
    >
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="p-1.5 rounded-lg bg-teal-600 text-white shadow-sm inline-flex items-center justify-center"
              style={{ padding: '0.4rem', borderRadius: '0.5rem', backgroundColor: '#0d9488', color: '#fff' }}
            >
              <Sparkles size={18} />
            </span>
            <h3 className="font-bold text-sm text-slate-900" style={{ fontWeight: 700, fontSize: '0.95rem', margin: 0, color: '#0f172a' }}>
              Builder Visual Halaman
            </h3>
            <span
              className="text-xs bg-teal-100 text-teal-800 font-semibold px-2 py-0.5 rounded-full"
              style={{ fontSize: '0.75rem', backgroundColor: '#ccfbf1', color: '#115e59', padding: '0.15rem 0.5rem', borderRadius: '9999px', fontWeight: 600 }}
            >
              {layout.length} Bagian Tersusun
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1 max-w-xl" style={{ fontSize: '0.8rem', color: '#475569', marginTop: '0.35rem' }}>
            Susun halaman secara visual: geser urutan bagian, ubah teks &amp; gambar, lalu lihat pratinjau sebelum menerbitkan.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          {canSave && modified && (
            <button
              type="button"
              onClick={() => void save('draft')}
              disabled={isSaving}
              className="px-4 py-2.5 rounded-lg border border-teal-700 text-teal-800 text-xs font-bold hover:bg-teal-50 disabled:opacity-60 cursor-pointer transition-all"
            >
              {isSaving && saveIntent === 'draft' ? 'Menyimpan…' : 'Simpan Draf'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="w-full sm:w-auto px-5 py-2.5 bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-xs font-bold rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
            style={{
              padding: '0.65rem 1.25rem',
              backgroundColor: '#0f766e',
              color: '#fff',
              fontSize: '0.825rem',
              fontWeight: 700,
              borderRadius: '0.5rem',
              border: 'none',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              boxShadow: '0 2px 4px rgba(15, 118, 110, 0.25)',
            }}
          >
            <Layers size={16} />
            <span>Buka Visual Page Builder</span>
          </button>
        </div>
      </div>
    </div>
  );

  // Fullscreen Portal Builder UI
  const portalModal =
    isOpen &&
    typeof document !== 'undefined' &&
    createPortal(
      <div
        ref={portalRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Builder visual: ${title}`}
        className="kala-builder-portal fixed inset-0 z-[99999] bg-slate-900 flex flex-col font-sans select-none overflow-hidden transition-opacity duration-150"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: '100vw',
          height: '100vh',
          zIndex: 99999,
          backgroundColor: '#0f172a',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Narrow screen advisory banner */}
        <div className="md:hidden bg-amber-500/10 border-b border-amber-500/30 px-3 py-1.5 text-xs text-amber-200 text-center shrink-0">
          Layar sempit terdeteksi. Disarankan memakai laptop/desktop untuk pengalaman menyusun visual yang optimal.
        </div>

        {/* Top Navbar */}
        <header className="h-[52px] bg-slate-900 border-b border-slate-800 px-3 sm:px-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full bg-teal-400 motion-safe:animate-pulse shrink-0"
              aria-hidden="true"
            />
            <h1
              className="text-sm font-bold text-white truncate max-w-[150px] sm:max-w-[260px]"
              title={title}
            >
              {title}
            </h1>

            <ScheduleBadge isPublished={status === 'published'} event={pendingEvent} showDetail />

            <span className="hidden lg:inline text-xs text-slate-400" aria-live="polite">
              {isSaving
                ? saveIntent === 'publish'
                  ? 'Menerbitkan…'
                  : 'Menyimpan…'
                : modified
                ? '● Belum disimpan'
                : lastSavedAt
                ? `Tersimpan ${new Date(lastSavedAt).toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : null}
            </span>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              title="Panduan singkat builder"
              aria-label="Buka panduan singkat builder"
              className="flex items-center gap-1 p-1.5 min-h-[28px] min-w-[28px] text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors cursor-pointer"
            >
              <HelpCircle size={16} />
              <span className="hidden lg:inline text-xs font-semibold">Panduan</span>
            </button>

            <div className="h-4 w-px bg-slate-700 mx-1" aria-hidden="true" />

            <button
              type="button"
              onClick={() => canUndo && undo(layout)}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-30 transition-colors cursor-pointer"
            >
              <Undo2 size={16} />
            </button>
            <button
              type="button"
              onClick={() => canRedo && redo(layout)}
              disabled={!canRedo}
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-30 transition-colors cursor-pointer"
            >
              <Redo2 size={16} />
            </button>

            <div className="h-4 w-px bg-slate-700 mx-1" aria-hidden="true" />

            {canSave && (
              <button
                type="button"
                onClick={() => void save('draft')}
                disabled={isSaving}
                className="flex items-center gap-1.5 py-1.5 px-2.5 sm:px-3 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-100 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                aria-label="Simpan draf (tidak tayang)"
                title="Simpan Draf (Ctrl+S) — tidak tayang di website"
              >
                {isSaving && saveIntent === 'draft' ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Save size={15} />
                )}
                <span className="hidden sm:inline">Simpan Draf</span>
              </button>
            )}

            {canPublish && (
              <>
                <span className="hidden xl:inline text-xs text-slate-400 whitespace-nowrap" aria-hidden="true">
                  Terbitkan = langsung tayang
                </span>
                <button
                  type="button"
                  onClick={() => setShowPublishConfirm(true)}
                  disabled={isSaving}
                  className="flex items-center gap-1.5 py-1.5 px-2.5 sm:px-3 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white rounded-lg text-xs font-bold transition-colors shadow-sm cursor-pointer"
                  aria-label={docInfo?.hasPublishedDoc ? 'Terbitkan perubahan' : 'Terbitkan'}
                  title="Terbitkan — halaman langsung tampil di website"
                >
                  {isSaving && saveIntent === 'publish' ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Rocket size={15} />
                  )}
                  <span className="hidden sm:inline">
                    {docInfo?.hasPublishedDoc ? 'Terbitkan Perubahan' : 'Terbitkan'}
                  </span>
                </button>
              </>
            )}

            <div className="h-4 w-px bg-slate-700 mx-1" aria-hidden="true" />

            <button
              type="button"
              onClick={() => (modified ? setShowCloseConfirm(true) : setIsOpen(false))}
              className="flex items-center gap-1.5 py-1.5 px-2.5 sm:px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              aria-label="Tutup builder"
            >
              <X size={15} />
              <span className="hidden sm:inline">Tutup</span>
            </button>
          </div>
        </header>

        {/* Mobile/tablet view switcher — editor dan pratinjau tidak muat berdampingan */}
        <div
          className="md:hidden flex items-center gap-1 bg-slate-800 border-b border-slate-700 p-1.5 shrink-0"
          role="tablist"
          aria-label="Tampilan builder"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'editor'}
            onClick={() => setMobileView('editor')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-bold transition-colors ${
              mobileView === 'editor'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-300 hover:bg-slate-700'
            }`}
          >
            <PenLine size={14} />
            Editor
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'preview'}
            onClick={() => setMobileView('preview')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-bold transition-colors ${
              mobileView === 'preview'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Eye size={14} />
            Pratinjau
          </button>
        </div>

        {saveError && (
          <div role="alert" className="shrink-0 bg-red-950 border-b border-red-800 px-4 py-2 text-xs text-red-200">
            {saveError}
          </div>
        )}

        <BuilderValidationBanner
          layout={layout}
          onFocusSection={(id) => setSelectedSectionId(id)}
          onOpenFormMode={() => {
            setIsOpen(false);
            setShowCloseConfirm(false);
          }}
        />

        {/* Main 2-Column Split Workspace */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Sidebar (360px on desktop) */}
          <aside className={`w-full md:w-[360px] bg-white border-r border-slate-200 flex-col shrink-0 overflow-hidden shadow-sm ${mobileView === 'editor' ? 'flex' : 'hidden'} md:flex`}>
            {selectedBlock ? (
              <BuilderErrorBoundary
                compact
                resetKey={selectedSectionId}
                title="Pengaturan seksi gagal dimuat"
                description="Seksi lain dan perubahan yang sudah dibuat tetap aman. Kembali ke daftar seksi untuk melanjutkan."
                onReset={() => setSelectedSectionId(null)}
              >
                <SectionSettings
                  block={selectedBlock}
                  onBack={() => {
                    setSelectedSectionId(null);
                    setSelectedNested(null);
                  }}
                  onUpdate={(updates, structural) => selectedBlock.id && updateSection(selectedBlock.id, updates, structural)}
                  onAddInnerItem={(path, defaults) =>
                    selectedBlock.id && addInnerItem(selectedBlock.id, path, defaults)
                  }
                  onRemoveInnerItem={(path, idx) =>
                    selectedBlock.id && removeInnerItem(selectedBlock.id, path, idx)
                  }
                  onUpdateInnerItem={(path, idx, fields) =>
                    selectedBlock.id && updateInnerItem(selectedBlock.id, path, idx, fields)
                  }
                  canUseAdvanced={canUseAdvanced}
                  activeNestedSelection={selectedNested}
                  onNestedSelectionChange={setSelectedNested}
                />
              </BuilderErrorBoundary>
            ) : (
              <SectionTree
                layout={layout}
                selectedId={selectedSectionId}
                onSelect={(id) => {
                  setSelectedSectionId(id);
                  setSelectedNested(null);
                }}
                onReorder={reorderSections}
                onToggleDisabled={toggleDisabled}
                onDuplicate={(id) => {
                  const newId = duplicateSection(id);
                  if (newId) {
                    setSelectedSectionId(newId);
                    setSelectedNested(null);
                  }
                }}
                onDelete={(id) => {
                  removeSection(id);
                  if (selectedSectionId === id) {
                    setSelectedSectionId(null);
                    setSelectedNested(null);
                  }
                }}
                onOpenAddMenu={() => setIsAddMenuOpen(true)}
                nestedSelection={
                  selectedNested && selectedSectionId
                    ? { sectionId: selectedSectionId, ...selectedNested }
                    : null
                }
                onSelectNested={(sectionId, column, index) => {
                  setSelectedSectionId(sectionId);
                  setSelectedNested({ column, index });
                }}
              />
            )}
          </aside>

          {/* Right Canvas (Live Preview Frame) */}
          <main className={`flex-1 overflow-hidden ${mobileView === 'preview' ? 'block' : 'hidden'} md:block`}>
            <BuilderErrorBoundary
              resetKey={`${docInfo?.id || 'new'}:${slug}`}
              title="Pratinjau gagal dimuat"
              description="Editor tetap bisa digunakan. Coba muat ulang pratinjau; jika masih gagal, simpan draf lalu buka builder kembali."
            >
              <PreviewFrame
                collection={collectionSlug}
                docId={docInfo?.id}
                slug={slug}
                hasUnsavedChanges={modified}
                selectedSectionId={selectedSectionId}
                onSelectFromIframe={(sectionId) => {
                  setSelectedSectionId(sectionId);
                  setSelectedNested(null);
                }}
                lastSaved={lastUpdateTime}
                onSaveDraft={() => save('draft')}
                isSavingDraft={isSaving && saveIntent === 'draft'}
                canSaveDraft={canSave}
              />
            </BuilderErrorBoundary>
          </main>
        </div>

        {/* Add Section Modal Catalog */}
        <AddSectionMenu
          isOpen={isAddMenuOpen}
          onClose={() => setIsAddMenuOpen(false)}
          onSelectBlock={(newSlug) => {
            const newId = addSection(newSlug);
            if (newId) setSelectedSectionId(newId);
          }}
          onSelectTemplate={(templateBlocks) => {
            const firstId = applyTemplate(templateBlocks, 'append');
            if (firstId) setSelectedSectionId(firstId);
          }}
          canUseAdvanced={canUseAdvanced}
        />

        {/* First-run onboarding */}
        {showOnboarding && (
          <div className="absolute inset-0 z-[100001] flex items-center justify-center bg-slate-950/70 p-4">
            <div
              ref={onboardingDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="kala-onboarding-title"
              aria-describedby="kala-onboarding-desc"
              className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-teal-700">
                  Panduan {onboardingStep + 1} dari {ONBOARDING_STEPS.length}
                </span>
                <button
                  type="button"
                  onClick={dismissOnboarding}
                  aria-label="Tutup panduan"
                  className="p-1 min-h-[28px] min-w-[28px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded transition-colors"
                >
                  <X size={16} />
                </button>
              </div>

              <h2 id="kala-onboarding-title" className="mt-3 text-base font-bold text-slate-900 m-0">
                {ONBOARDING_STEPS[onboardingStep].title}
              </h2>
              <p id="kala-onboarding-desc" className="mt-2 text-xs leading-relaxed text-slate-600">
                {ONBOARDING_STEPS[onboardingStep].description}
              </p>

              <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
                {ONBOARDING_STEPS.map((step, index) => (
                  <span
                    key={step.title}
                    className={`h-1.5 rounded-full transition-all ${
                      index === onboardingStep ? 'w-6 bg-teal-600' : 'w-1.5 bg-slate-300'
                    }`}
                  />
                ))}
              </div>

              <div className="mt-4 flex gap-2">
                {onboardingStep > 0 && (
                  <button
                    type="button"
                    onClick={() => setOnboardingStep((step) => Math.max(0, step - 1))}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Kembali
                  </button>
                )}
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    if (onboardingStep < ONBOARDING_STEPS.length - 1) {
                      setOnboardingStep((step) => step + 1);
                    } else {
                      dismissOnboarding();
                    }
                  }}
                  className="flex-1 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 cursor-pointer transition-all"
                >
                  {onboardingStep < ONBOARDING_STEPS.length - 1 ? 'Lanjut' : 'Mulai menyusun'}
                </button>
              </div>

              <button
                type="button"
                onClick={dismissOnboarding}
                className="mt-2 w-full text-xs text-slate-500 hover:text-slate-700 underline"
              >
                Jangan tampilkan lagi
              </button>
            </div>
          </div>
        )}

        {/* Publish Confirmation Modal */}
        {showPublishConfirm && (
          <div
            className="absolute inset-0 z-[100000] flex items-center justify-center bg-slate-950/70 p-4"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowPublishConfirm(false);
            }}
          >
            <div
              ref={publishDialogRef}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="kala-publish-title"
              aria-describedby="kala-publish-desc"
              className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl"
            >
              <h2 id="kala-publish-title" className="text-base font-bold text-slate-900 m-0">
                Terbitkan halaman?
              </h2>
              <p id="kala-publish-desc" className="mt-2 text-xs leading-relaxed text-slate-600">
                Halaman <strong>{title}</strong> akan <strong>langsung tampil di website</strong>{' '}
                setelah diterbitkan.
                {modified ? ' Perubahan yang belum disimpan akan ikut disimpan.' : ''}
              </p>

              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  autoFocus
                  disabled={isSaving}
                  onClick={async () => {
                    const ok = await save('publish');
                    if (ok) setShowPublishConfirm(false);
                  }}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer transition-all"
                >
                  {isSaving && saveIntent === 'publish' ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Rocket size={14} />
                  )}
                  {isSaving && saveIntent === 'publish' ? 'Menerbitkan…' : 'Ya, terbitkan sekarang'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowPublishConfirm(false)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-500 text-center">
                Ingin cek dulu? Klik Batal, lalu <em>Simpan Draf</em> untuk melihat pratinjau.
              </p>
            </div>
          </div>
        )}

        {/* Help / Quick Guide Modal */}
        {showHelp && (
          <div
            className="absolute inset-0 z-[100000] flex items-center justify-center bg-slate-950/70 p-4"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowHelp(false);
            }}
          >
            <div
              ref={helpDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="kala-help-title"
              className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl max-h-[85vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="kala-help-title" className="text-base font-bold text-slate-900 m-0">
                    Panduan singkat
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Enam langkah menyusun halaman tanpa bantuan teknis.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowHelp(false)}
                  aria-label="Tutup panduan"
                  className="p-1 min-h-[28px] min-w-[28px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded transition-colors"
                >
                  <X size={16} />
                </button>
              </div>

              <ol className="mt-4 space-y-3 text-xs text-slate-700">
                {[
                  ['Pilih bagian', 'Klik salah satu bagian di panel kiri untuk mengedit isinya.'],
                  ['Tambah bagian', 'Klik “Tambah Bagian”, lalu pilih komponen dari katalog.'],
                  ['Buat kolom', 'Pilih “Baris Berkolom (2–4 konten sejajar)” untuk menaruh konten berdampingan.'],
                  ['Isi kolom', 'Di tiap kolom, klik Teks, Gambar, atau Tombol. Untuk mengedit, klik nama blok di dalam kolom.'],
                  ['Simpan & lihat pratinjau', 'Klik “Simpan Draf” agar pratinjau diperbarui. Draf belum tayang di website.'],
                  ['Terbitkan', 'Jika sudah yakin, klik “Terbitkan”. Halaman langsung tampil di website.'],
                ].map(([stepTitle, stepDesc], index) => (
                  <li key={stepTitle} className="flex gap-2.5">
                    <span className="shrink-0 w-5 h-5 rounded-full bg-teal-100 text-teal-800 text-xs font-bold flex items-center justify-center">
                      {index + 1}
                    </span>
                    <span>
                      <strong className="block text-slate-900">{stepTitle}</strong>
                      <span className="text-slate-600 leading-snug">{stepDesc}</span>
                    </span>
                  </li>
                ))}
              </ol>

              <div className="mt-5 rounded-lg bg-slate-50 border border-slate-200 p-3 text-[13px] text-slate-600 leading-relaxed">
                <strong className="text-slate-800">Tips:</strong> preview hanya diperbarui setelah
                draf disimpan. Gunakan tombol Undo (Ctrl+Z) jika salah menambah atau menghapus bagian.
              </div>

              <button
                type="button"
                onClick={() => setShowHelp(false)}
                className="mt-4 w-full rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 cursor-pointer transition-all"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}

        {/* Close Confirmation Modal */}
        {showCloseConfirm && (
          <div
            className="absolute inset-0 z-[100000] flex items-center justify-center bg-slate-950/70 p-4"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowCloseConfirm(false);
            }}
          >
            <div
              ref={confirmDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="kala-close-title"
              aria-describedby="kala-close-desc"
              className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl"
            >
              <h2 id="kala-close-title" className="text-base font-bold text-slate-900 m-0">
                Tutup builder?
              </h2>
              <p id="kala-close-desc" className="mt-2 text-xs leading-relaxed text-slate-600">
                Masih ada perubahan yang <strong>belum disimpan</strong>. Menutup builder tidak menghapus
                perubahan — perubahan tetap ada di formulir sampai Anda menekan <em>Simpan Draf</em>.
              </p>

              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={async () => {
                    const ok = await save('draft');
                    if (ok) {
                      setShowCloseConfirm(false);
                      setIsOpen(false);
                    }
                  }}
                  className="w-full rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer transition-all"
                >
                  {isSaving ? 'Menyimpan…' : 'Simpan Draf & Tutup'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowCloseConfirm(false);
                    setIsOpen(false);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Tutup Tanpa Menyimpan
                </button>

                <button
                  type="button"
                  onClick={() => setShowCloseConfirm(false)}
                  className="w-full rounded-lg px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </div>
          </div>
        )}
      </div>,
      document.body,
    );

  return (
    <>
      {inFormCard}
      {portalModal}
    </>
  );
};
