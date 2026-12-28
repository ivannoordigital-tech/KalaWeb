/**
 * Skrip editor pelanggan Undangan Digital Kala (Fase 3).
 *
 * Alur:
 * 1. Token dibaca dari `location.hash` (fragmen URL tidak pernah dikirim ke server).
 *    Format tidak valid -> tampilkan "Link edit tidak berlaku" TANPA request API.
 * 2. Token hanya disimpan di variabel modul dan dikirim lewat header
 *    `Authorization: Bearer <token>` ke `/undangan/api/editor/*` (same-origin).
 * 3. Form memakai textContent / properti .value (tanpa injeksi HTML mentah).
 */
import {
  buildBaseInvitationLink,
  buildEditorPatchBody,
  buildGuestLink,
  EDITOR_LIMITS,
  extractTokenFromHash,
  formatDateTimeWib,
  formValuesFromSession,
  isValidDateOnly,
  validateEditorForm,
  type EditorFormValues,
  type EditorSession,
} from '../lib/invitations/editor-common';
import {
  editorDeleteMedia,
  editorDeleteRsvp,
  editorGetRsvps,
  editorGetSession,
  editorPatchPhotos,
  editorPatchSession,
  editorPublish,
  editorUploadMedia,
  type EditorApiError,
  type EditorSessionResult,
} from '../lib/invitations/editor-client';
import {
  getTemplateDefinition,
  isTemplateId,
  normalizeTemplateId,
} from '../lib/invitations/templates';
import {
  PREVIEW_MESSAGE_TYPE,
  buildPreviewPayload,
  type PreviewPayload,
} from '../lib/invitations/preview';
import {
  attendanceLabel,
  formatRsvpDateWib,
  type EditorRsvp,
  type RsvpCounts,
} from '../lib/invitations/rsvp';
import { compressImageFile, ImageCompressError } from './undangan-image';

interface EditorState {
  token: string;
  session: EditorSession | null;
  mediaBase: string;
  busy: boolean;
}

const state: EditorState = {
  token: '',
  session: null,
  mediaBase: '',
  busy: false,
};

interface PreviewMessage {
  type: typeof PREVIEW_MESSAGE_TYPE;
  payload: PreviewPayload;
}

const previewState = {
  frameLoaded: false,
  pendingMessage: null as PreviewMessage | null,
  debounceTimer: undefined as number | undefined,
};

const PREVIEW_MOBILE_QUERY = '(max-width: 1023px)';

const FIELD_INPUT_IDS: Record<string, string> = {
  template_id: 'field-template',
  event_title: 'field-event-title',
  celebrated_name: 'field-celebrated-name',
  event_date: 'field-event-date',
  event_time: 'field-event-time',
  location_name: 'field-location-name',
  maps_url: 'field-maps-url',
  opening_text: 'field-opening-text',
  greeting_text: 'field-greeting-text',
  closing_text: 'field-closing-text',
  tagline: 'field-tagline',
  quote_text: 'field-quote-text',
  quote_source: 'field-quote-source',
  dress_code: 'field-dress-code',
};

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function setText(el: HTMLElement | null, text: string): void {
  if (el) el.textContent = text;
}

function showEl(el: HTMLElement | null): void {
  if (el) el.hidden = false;
}

function hideEl(el: HTMLElement | null): void {
  if (el) el.hidden = true;
}

function setInputValue(id: string, value: string): void {
  const el = byId<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id);
  if (el) el.value = value;
}

function getInputValue(id: string): string {
  const el = byId<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id);
  return el ? String(el.value ?? '') : '';
}

function fallbackTodayWib(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return '';
  }
}

let toastTimer: number | undefined;

function showToast(message: string, kind: 'success' | 'error' | 'info' = 'info'): void {
  const toast = byId<HTMLDivElement>('editor-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.className = `editor-toast editor-toast--${kind}`;
  toast.hidden = false;
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 3800);
}

function showBanner(message: string): void {
  const banner = byId<HTMLParagraphElement>('editor-error-banner');
  if (!banner) return;
  banner.textContent = message;
  banner.hidden = false;
}

function hideBanner(): void {
  const banner = byId<HTMLParagraphElement>('editor-error-banner');
  if (!banner) return;
  banner.textContent = '';
  banner.hidden = true;
}

function showInvalid(): void {
  hideEl(byId('editor-loading'));
  hideEl(byId('editor-app'));
  hideEl(byId('editor-load-error'));
  showEl(byId('editor-invalid'));
}

function showLoadError(message: string): void {
  hideEl(byId('editor-loading'));
  hideEl(byId('editor-app'));
  hideEl(byId('editor-invalid'));
  setText(byId('editor-load-error-text'), message);
  showEl(byId('editor-load-error'));
}

function showApp(): void {
  hideEl(byId('editor-loading'));
  hideEl(byId('editor-invalid'));
  hideEl(byId('editor-load-error'));
  showEl(byId('editor-app'));
}

function setBusy(busy: boolean): void {
  state.busy = busy;
  for (const id of ['btn-save-draft', 'btn-publish']) {
    const button = byId<HTMLButtonElement>(id);
    if (button) button.disabled = busy;
  }
  const photoInput = byId<HTMLInputElement>('photo-input');
  if (photoInput) photoInput.disabled = busy;
}

function clearFieldErrors(): void {
  document.querySelectorAll<HTMLElement>('[data-error-for]').forEach((el) => {
    el.textContent = '';
  });
}

function setFieldErrors(fieldErrors: Record<string, string>): void {
  document.querySelectorAll<HTMLElement>('[data-error-for]').forEach((el) => {
    const key = el.dataset.errorFor || '';
    el.textContent = fieldErrors[key] || '';
  });
}

function focusFirstError(fieldErrors: Record<string, string>): void {
  for (const key of Object.keys(fieldErrors)) {
    const id = FIELD_INPUT_IDS[key];
    if (!id) continue;
    if (key === 'template_id') {
      const radio = document.querySelector<HTMLInputElement>('input[name="template_id"]');
      if (radio) {
        radio.focus();
        return;
      }
    }
    const el = byId<HTMLElement>(id);
    if (el) {
      el.focus();
      return;
    }
  }
}

function getSelectedTemplate(): string {
  const checked = document.querySelector<HTMLInputElement>('input[name="template_id"]:checked');
  return checked?.value || EDITOR_LIMITS.templateIdDefault;
}

function readForm(): EditorFormValues {
  return {
    template_id: getSelectedTemplate() || EDITOR_LIMITS.templateIdDefault,
    event_title: getInputValue('field-event-title').trim(),
    celebrated_name: getInputValue('field-celebrated-name').trim(),
    event_date: getInputValue('field-event-date').trim(),
    event_time: getInputValue('field-event-time').trim(),
    location_name: getInputValue('field-location-name').trim(),
    maps_url: getInputValue('field-maps-url').trim(),
    opening_text: getInputValue('field-opening-text').trim(),
    greeting_text: getInputValue('field-greeting-text').trim(),
    closing_text: getInputValue('field-closing-text').trim(),
    tagline: getInputValue('field-tagline').trim(),
    quote_text: getInputValue('field-quote-text').trim(),
    quote_source: getInputValue('field-quote-source').trim(),
    dress_code: getInputValue('field-dress-code').trim(),
  };
}

function setPhotoError(message: string): void {
  setText(byId('photo-error'), message);
}

function setPhotoProgress(message: string): void {
  setText(byId('photo-progress'), message);
}

function setTemplateRadio(value: string): void {
  const target = normalizeTemplateId(value);
  const radios = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="template_id"]')
  );
  for (const radio of radios) {
    radio.checked = radio.value === target;
  }
}

function setTemplateStatus(message: string): void {
  setText(byId<HTMLParagraphElement>('template-save-status'), message);
}

function updateGuestLink(): void {
  const session = state.session;
  const input = byId<HTMLInputElement>('guest-name');
  const row = byId<HTMLDivElement>('guest-link-row');
  const output = byId<HTMLInputElement>('guest-link-input');
  if (!session || !input || !row || !output) return;
  const link = buildGuestLink(window.location.origin, session.customer_slug, input.value);
  if (link) {
    output.value = link;
    row.hidden = false;
  } else {
    output.value = '';
    row.hidden = true;
  }
}

function applySession(session: EditorSession, options: { syncForm?: boolean } = {}): void {
  const syncForm = options.syncForm !== false;

  if (!isValidDateOnly(session.today)) {
    session.today = fallbackTodayWib();
  }

  if (syncForm) {
    const values = formValuesFromSession(session);
    setTemplateRadio(values.template_id || EDITOR_LIMITS.templateIdDefault);
    setInputValue('field-event-title', values.event_title);
    setInputValue('field-celebrated-name', values.celebrated_name);
    setInputValue('field-event-date', values.event_date);
    setInputValue(
      'field-event-time',
      values.event_time ? values.event_time.replace('.', ':') : ''
    );
    setInputValue('field-location-name', values.location_name);
    setInputValue('field-maps-url', values.maps_url);
    setInputValue('field-opening-text', values.opening_text);
    setInputValue('field-greeting-text', values.greeting_text);
    setInputValue('field-closing-text', values.closing_text);
    setInputValue('field-tagline', values.tagline);
    setInputValue('field-quote-text', values.quote_text);
    setInputValue('field-quote-source', values.quote_source);
    setInputValue('field-dress-code', values.dress_code);
  }

  const dateInput = byId<HTMLInputElement>('field-event-date');
  if (dateInput && isValidDateOnly(session.today)) {
    dateInput.min = session.today;
  }

  setText(
    byId('editor-status-badge'),
    session.status === 'published' ? 'Published' : 'Draft'
  );

  const purgeInfo = byId<HTMLParagraphElement>('editor-purge-info');
  if (session.status === 'published' && session.purge_at) {
    const formatted = formatDateTimeWib(session.purge_at) || session.purge_at;
    setText(purgeInfo, `Undangan berakhir otomatis pada ${formatted}.`);
    showEl(purgeInfo);
  } else {
    setText(purgeInfo, '');
    hideEl(purgeInfo);
  }

  const draftInfo = byId<HTMLParagraphElement>('editor-draft-info');
  if (session.status === 'draft' && session.draft_expires_at) {
    const formatted = formatDateTimeWib(session.draft_expires_at) || session.draft_expires_at;
    setText(
      draftInfo,
      `Draft yang tidak diubah akan dihapus otomatis setelah ${formatted}.`
    );
    showEl(draftInfo);
  } else {
    setText(draftInfo, '');
    hideEl(draftInfo);
  }

  const saveButton = byId<HTMLButtonElement>('btn-save-draft');
  if (saveButton) {
    saveButton.textContent =
      session.status === 'published' ? 'Simpan perubahan' : 'Simpan draft';
  }
  const publishButton = byId<HTMLButtonElement>('btn-publish');
  if (publishButton) {
    if (session.status === 'published') {
      hideEl(publishButton);
    } else {
      showEl(publishButton);
      publishButton.textContent = 'Publish';
    }
  }

  const baseLink = session.customer_slug
    ? buildBaseInvitationLink(window.location.origin, session.customer_slug)
    : '';
  const baseInput = byId<HTMLInputElement>('base-link-input');
  if (baseInput) baseInput.value = baseLink;

  const publicLink = byId<HTMLAnchorElement>('link-public');
  const publicNote = byId<HTMLParagraphElement>('link-public-note');
  if (publicLink && publicNote) {
    if (baseLink && session.status === 'published') {
      publicLink.setAttribute('href', baseLink);
      publicLink.textContent = 'Buka halaman publik';
      showEl(publicLink);
      setText(
        publicNote,
        'Link publik aktif. Perubahan yang tersimpan langsung berlaku di halaman publik.'
      );
    } else {
      publicLink.removeAttribute('href');
      hideEl(publicLink);
      setText(publicNote, 'Publish undangan untuk membuka halaman publik.');
    }
  }

  renderPhotos(session);
  updateGuestLink();
  sendPreviewNow();
}

function makeSmallButton(
  label: string,
  ariaLabel: string,
  onClick: () => void,
  extraClass = ''
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `editor-button editor-button--small ${extraClass}`.trim();
  button.textContent = label;
  button.setAttribute('aria-label', ariaLabel);
  button.addEventListener('click', onClick);
  return button;
}

function renderPhotos(session: EditorSession): void {
  const list = byId<HTMLDivElement>('photos-list');
  if (!list) return;
  list.replaceChildren();

  if (session.photos.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'editor-hint';
    empty.textContent = 'Belum ada foto.';
    list.appendChild(empty);
    return;
  }

  session.photos.forEach((photo, index) => {
    const item = document.createElement('div');
    item.className = 'editor-photo';

    const img = document.createElement('img');
    img.className = 'editor-photo__img';
    img.alt = photo.alt || `Foto ${index + 1}`;
    img.loading = 'lazy';
    img.decoding = 'async';
    const src = resolvePhotoSrc(photo.thumbnail_url || photo.url || photo.hero_url);
    if (src) img.src = src;

    const meta = document.createElement('div');
    meta.className = 'editor-photo__meta';

    const name = document.createElement('p');
    name.className = 'editor-photo__name';
    name.textContent = photo.alt || `Foto ${index + 1}`;
    meta.appendChild(name);

    const actions = document.createElement('div');
    actions.className = 'editor-photo__actions';

    if (index > 0) {
      actions.appendChild(
        makeSmallButton('Naik', `Pindah foto ${index + 1} ke atas`, () => {
          void movePhoto(index, -1);
        })
      );
    }
    if (index < session.photos.length - 1) {
      actions.appendChild(
        makeSmallButton('Turun', `Pindah foto ${index + 1} ke bawah`, () => {
          void movePhoto(index, 1);
        })
      );
    }
    actions.appendChild(
      makeSmallButton(
        'Hapus',
        `Hapus foto ${index + 1}`,
        () => {
          void deletePhoto(photo.id);
        },
        'editor-button--danger'
      )
    );

    meta.appendChild(actions);
    item.appendChild(img);
    item.appendChild(meta);
    list.appendChild(item);
  });
}

function resolvePhotoSrc(raw: string | null): string {
  if (!raw) return '';
  const value = raw.trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/') && !value.startsWith('//') && state.mediaBase) {
    try {
      const base = new URL(state.mediaBase);
      if (base.protocol === 'https:' || base.protocol === 'http:') {
        return `${base.origin}${value}`;
      }
    } catch {
      return '';
    }
  }
  return '';
}

function getPreviewFrame(): HTMLIFrameElement | null {
  return byId<HTMLIFrameElement>('live-preview-frame');
}

function updatePreviewTemplateLabel(templateId: string): void {
  const def = getTemplateDefinition(templateId);
  setText(byId('live-preview-template'), `Template: ${def.name}`);
}

function buildCurrentPreviewMessage(): PreviewMessage {
  const payload = buildPreviewPayload({
    values: readForm(),
    photos: state.session?.photos || [],
    guestName: getInputValue('guest-name'),
    mediaBase: state.mediaBase,
  });
  updatePreviewTemplateLabel(payload.template_id);
  return { type: PREVIEW_MESSAGE_TYPE, payload };
}

function postPreviewToFrame(frame: HTMLIFrameElement, message: PreviewMessage): boolean {
  const win = frame.contentWindow;
  if (!win) return false;
  try {
    win.postMessage(message, window.location.origin);
    return true;
  } catch {
    return false;
  }
}

function sendPreviewNow(): void {
  if (!state.session) return;
  const frame = getPreviewFrame();
  if (!frame) return;
  const message = buildCurrentPreviewMessage();
  previewState.pendingMessage = message;
  if (!previewState.frameLoaded) return;
  if (postPreviewToFrame(frame, message)) {
    previewState.pendingMessage = null;
  }
}

function schedulePreviewUpdate(delay = 150): void {
  if (!state.session) return;
  if (previewState.debounceTimer !== undefined) {
    window.clearTimeout(previewState.debounceTimer);
  }
  previewState.debounceTimer = window.setTimeout(() => {
    previewState.debounceTimer = undefined;
    sendPreviewNow();
  }, delay);
}

function markPreviewFrameLoaded(frame: HTMLIFrameElement): void {
  previewState.frameLoaded = true;
  if (!state.session) return;
  const message = previewState.pendingMessage || buildCurrentPreviewMessage();
  previewState.pendingMessage = null;
  if (!postPreviewToFrame(frame, message)) {
    previewState.pendingMessage = message;
  }
}

function initPreviewFrame(): void {
  const frame = getPreviewFrame();
  if (!frame) return;

  // Bila iframe sudah selesai dimuat sebelum listener terpasang.
  try {
    const doc = frame.contentDocument;
    if (doc && doc.readyState === 'complete' && doc.URL && doc.URL !== 'about:blank') {
      previewState.frameLoaded = true;
      if (state.session) {
        previewState.pendingMessage = buildCurrentPreviewMessage();
      }
    }
  } catch {
    // akses dokumen ditolak (sandbox) — andalkan event load.
  }

  frame.addEventListener('load', () => {
    markPreviewFrameLoaded(frame);
  });
}

function isMobilePreviewLayout(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia(PREVIEW_MOBILE_QUERY).matches
  );
}

function setMobilePreviewOpen(open: boolean): void {
  const panel = byId<HTMLElement>('live-preview-panel');
  const button = byId<HTMLButtonElement>('btn-preview');
  if (!panel) return;
  if (open) {
    panel.classList.add('is-open');
    document.body.classList.add('editor-preview-open');
    button?.setAttribute('aria-expanded', 'true');
    sendPreviewNow();
    const closeButton = byId<HTMLButtonElement>('btn-preview-close');
    if (closeButton) closeButton.focus();
    return;
  }
  panel.classList.remove('is-open');
  document.body.classList.remove('editor-preview-open');
  button?.setAttribute('aria-expanded', 'false');
}

function togglePreview(): void {
  if (!state.session) return;
  const panel = byId<HTMLElement>('live-preview-panel');
  if (!panel) return;
  if (!isMobilePreviewLayout()) {
    // Desktop: panel selalu tampil di kolom kanan; tombol hanya memicu kirim ulang.
    sendPreviewNow();
    return;
  }
  if (panel.classList.contains('is-open')) {
    setMobilePreviewOpen(false);
    byId<HTMLButtonElement>('btn-preview')?.focus();
  } else {
    setMobilePreviewOpen(true);
  }
}

function closeMobilePreview(): void {
  if (!isMobilePreviewLayout()) return;
  const panel = byId<HTMLElement>('live-preview-panel');
  if (!panel || !panel.classList.contains('is-open')) return;
  setMobilePreviewOpen(false);
  byId<HTMLButtonElement>('btn-preview')?.focus();
}

function renderRsvpCounts(counts: RsvpCounts): void {
  setText(byId('rsvp-count-hadir'), String(counts.hadir));
  setText(byId('rsvp-count-tidak-hadir'), String(counts.tidak_hadir));
  setText(byId('rsvp-count-total'), String(counts.total));
}

function renderRsvps(rsvps: EditorRsvp[]): void {
  const list = byId<HTMLDivElement>('rsvp-recap-list');
  if (!list) return;
  list.replaceChildren();

  if (rsvps.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'editor-hint';
    empty.textContent = 'Belum ada RSVP.';
    list.appendChild(empty);
    return;
  }

  for (const rsvp of rsvps) {
    const card = document.createElement('div');
    card.className = 'editor-rsvp-item';

    const head = document.createElement('div');
    head.className = 'editor-rsvp-item__head';

    const name = document.createElement('p');
    name.className = 'editor-rsvp-item__name';
    name.textContent = rsvp.guest_name || '(tanpa nama)';
    head.appendChild(name);

    const badge = document.createElement('span');
    badge.className = `editor-rsvp-item__badge editor-rsvp-item__badge--${
      rsvp.attendance === 'hadir' ? 'hadir' : 'tidak'
    }`;
    badge.textContent = attendanceLabel(rsvp.attendance);
    head.appendChild(badge);
    card.appendChild(head);

    if (rsvp.message) {
      const message = document.createElement('p');
      message.className = 'editor-rsvp-item__message';
      message.textContent = rsvp.message;
      card.appendChild(message);
    }

    const meta = document.createElement('div');
    meta.className = 'editor-rsvp-item__meta';
    const dateText = formatRsvpDateWib(rsvp.created_at);
    if (dateText) {
      const date = document.createElement('span');
      date.className = 'editor-rsvp-item__date';
      date.textContent = dateText;
      meta.appendChild(date);
    }
    meta.appendChild(
      makeSmallButton(
        'Hapus',
        `Hapus entri RSVP ${rsvp.guest_name || ''}`.trim(),
        () => {
          void deleteRsvpEntry(rsvp.id);
        },
        'editor-button--danger'
      )
    );
    card.appendChild(meta);
    list.appendChild(card);
  }
}

async function loadRsvps(): Promise<void> {
  if (!state.session) return;
  const statusEl = byId<HTMLParagraphElement>('rsvp-recap-status');
  setText(statusEl, 'Memuat rekap RSVP…');
  let res;
  try {
    res = await editorGetRsvps(state.token);
  } catch {
    setText(statusEl, 'Gagal memuat rekap RSVP.');
    return;
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      showInvalid();
      return;
    }
    setText(statusEl, res.message);
    return;
  }
  renderRsvpCounts(res.counts);
  renderRsvps(res.rsvps);
  setText(statusEl, res.rsvps.length > 0 ? `${res.rsvps.length} entri RSVP.` : 'Belum ada RSVP.');
  if (state.session) state.session.rsvp_count = res.counts.total;
}

async function deleteRsvpEntry(rsvpId: string | number): Promise<void> {
  if (!state.session || state.busy) return;
  const confirmed = window.confirm(
    'Hapus entri RSVP ini secara permanen? Tindakan ini tidak dapat dibatalkan.'
  );
  if (!confirmed) return;
  setBusy(true);
  const res = await editorDeleteRsvp(state.token, rsvpId);
  setBusy(false);
  if (!res.ok) {
    if (res.status === 401 || res.status === 404) {
      showInvalid();
      return;
    }
    showToast(res.message, 'error');
    return;
  }
  showToast('Entri RSVP dihapus permanen.', 'success');
  await loadRsvps();
}

async function loadSession(): Promise<void> {
  hideEl(byId('editor-invalid'));
  hideEl(byId('editor-load-error'));
  showEl(byId('editor-loading'));
  hideEl(byId('editor-app'));

  let res: EditorSessionResult | EditorApiError;
  try {
    res = await editorGetSession(state.token);
  } catch {
    showLoadError('Terjadi kesalahan saat memuat data undangan.');
    return;
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      showInvalid();
      return;
    }
    showLoadError(res.message);
    return;
  }

  state.session = res.session;
  applySession(res.session);
  showApp();
  void loadRsvps();
}

async function handleSessionResult(
  res: EditorSessionResult | EditorApiError,
  successMessage: string
): Promise<boolean> {
  setBusy(false);
  if (!res.ok) {
    if (res.status === 401 || res.status === 404) {
      showInvalid();
      return false;
    }
    showBanner(res.message);
    showToast(res.message, 'error');
    return false;
  }
  state.session = res.session;
  applySession(res.session);
  hideBanner();
  if (successMessage) showToast(successMessage, 'success');
  return true;
}

async function saveDraft(): Promise<void> {
  const session = state.session;
  if (!session || state.busy) return;
  const values = readForm();
  clearFieldErrors();
  const validation = validateEditorForm(values, { mode: 'save', session });
  setFieldErrors(validation.fieldErrors);
  if (!validation.valid) {
    showBanner('Periksa kembali isian formulir.');
    focusFirstError(validation.fieldErrors);
    return;
  }
  hideBanner();
  setBusy(true);
  const res = await editorPatchSession(state.token, buildEditorPatchBody(values));
  await handleSessionResult(
    res,
    session.status === 'published' ? 'Perubahan tersimpan.' : 'Draft tersimpan.'
  );
}

async function publishInvitation(): Promise<void> {
  const session = state.session;
  if (!session || state.busy) return;
  if (session.status === 'published') {
    await saveDraft();
    return;
  }
  const values = readForm();
  clearFieldErrors();
  const validation = validateEditorForm(values, { mode: 'publish', session });
  setFieldErrors(validation.fieldErrors);
  if (!validation.valid) {
    showBanner('Periksa kembali isian wajib sebelum publish.');
    focusFirstError(validation.fieldErrors);
    return;
  }
  hideBanner();
  setBusy(true);

  const patchRes = await editorPatchSession(state.token, buildEditorPatchBody(values));
  if (!patchRes.ok) {
    await handleSessionResult(patchRes, '');
    return;
  }
  state.session = patchRes.session;
  applySession(patchRes.session, { syncForm: false });

  const publishRes = await editorPublish(state.token);
  const ok = await handleSessionResult(publishRes, 'Undangan berhasil dipublikasikan.');
  if (!ok) {
    setFieldErrors({});
  }
}

async function movePhoto(index: number, delta: number): Promise<void> {
  const session = state.session;
  if (!session || state.busy) return;
  const ids = session.photos.map((photo) => photo.id);
  const target = index + delta;
  if (target < 0 || target >= ids.length) return;
  const temp = ids[index];
  ids[index] = ids[target];
  ids[target] = temp;
  setBusy(true);
  setPhotoError('');
  const res = await editorPatchPhotos(state.token, ids);
  await handleSessionResult(res, 'Urutan foto disimpan.');
}

async function deletePhoto(mediaId: string | number): Promise<void> {
  const session = state.session;
  if (!session || state.busy) return;
  const confirmed = window.confirm(
    'Hapus foto ini? Foto yang dihapus beserta seluruh variannya tidak dapat dikembalikan.'
  );
  if (!confirmed) return;
  setBusy(true);
  setPhotoError('');
  const res = await editorDeleteMedia(state.token, mediaId);
  await handleSessionResult(res, 'Foto dihapus.');
}

function stageLabel(stage: string): string {
  switch (stage) {
    case 'validate':
      return 'memeriksa';
    case 'decode':
      return 'membaca';
    case 'resize':
      return 'mengubah ukuran';
    case 'encode':
      return 'mengompres';
    case 'done':
      return 'selesai';
    default:
      return 'memproses';
  }
}

async function handlePhotoUpload(files: File[]): Promise<void> {
  const session = state.session;
  if (!session || state.busy || files.length === 0) return;

  setPhotoError('');
  const remaining = EDITOR_LIMITS.maxPhotos - session.photos.length;
  if (remaining <= 0) {
    setPhotoError(`Maksimal ${EDITOR_LIMITS.maxPhotos} foto per undangan.`);
    return;
  }
  if (files.length > remaining) {
    setPhotoError(
      `Sisa slot foto: ${remaining}. Pilih maksimal ${remaining} foto sekaligus.`
    );
    return;
  }

  setBusy(true);
  let uploaded = 0;
  try {
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      setPhotoProgress(`Mengompres foto ${index + 1} dari ${files.length}…`);

      let compressed: Awaited<ReturnType<typeof compressImageFile>>;
      try {
        compressed = await compressImageFile(file, {
          onProgress: (stage, percent) => {
            setPhotoProgress(
              `Foto ${index + 1}/${files.length}: ${stageLabel(stage)}${
                typeof percent === 'number' ? ` ${percent}%` : ''
              }`
            );
          },
        });
      } catch (err: any) {
        const message =
          err instanceof ImageCompressError
            ? err.message
            : 'Gambar tidak dapat diproses.';
        throw new Error(`Foto ${index + 1}: ${message}`);
      }

      setPhotoProgress(`Mengunggah foto ${index + 1} dari ${files.length}…`);
      const res = await editorUploadMedia(state.token, {
        filename: compressed.filename,
        content_type: compressed.contentType,
        data_base64: compressed.dataBase64,
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 404) {
          showInvalid();
          return;
        }
        throw new Error(res.message);
      }

      state.session = res.session;
      uploaded += 1;
      applySession(res.session, { syncForm: false });
    }

    setPhotoProgress(
      uploaded > 0
        ? `${uploaded} foto berhasil diunggah dan dikompres otomatis.`
        : ''
    );
    if (uploaded > 0) showToast('Foto berhasil diunggah.', 'success');
  } catch (err: any) {
    setPhotoProgress('');
    setPhotoError(err?.message || 'Gagal mengunggah foto.');
    if (uploaded > 0) {
      showToast(`${uploaded} foto berhasil diunggah, 1 foto gagal.`, 'error');
    }
  } finally {
    setBusy(false);
    const input = byId<HTMLInputElement>('photo-input');
    if (input) input.value = '';
  }
}

async function handleTemplateChange(requested: string): Promise<void> {
  const session = state.session;
  if (!session || state.busy) return;
  const previous = normalizeTemplateId(session.template_id);
  const next = String(requested || '').trim();
  const errorEl = document.querySelector<HTMLElement>('[data-error-for="template_id"]');
  if (errorEl) errorEl.textContent = '';
  if (!isTemplateId(next)) {
    setTemplateRadio(previous);
    sendPreviewNow();
    if (errorEl) errorEl.textContent = 'Template undangan tidak dikenal.';
    return;
  }
  if (next === previous) return;
  setBusy(true);
  setTemplateStatus('Menyimpan pilihan template…');
  let res;
  try {
    res = await editorPatchSession(state.token, { template_id: next });
  } catch {
    res = { ok: false as const, status: 0, message: 'Tidak dapat terhubung ke layanan. Silakan coba lagi.' };
  }
  setBusy(false);
  if (!res.ok) {
    setTemplateRadio(previous);
    sendPreviewNow();
    if (res.status === 401 || res.status === 404) {
      showInvalid();
      return;
    }
    setTemplateStatus('');
    if (errorEl) errorEl.textContent = res.message;
    showToast(res.message, 'error');
    return;
  }
  state.session = res.session;
  applySession(res.session, { syncForm: false });
  setTemplateStatus('Template tersimpan.');
  showToast('Template undangan diperbarui.', 'success');
}

async function copyFromInput(input: HTMLInputElement | null): Promise<void> {
  if (!input || !input.value) return;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(input.value);
    } else {
      input.focus();
      input.select();
      const ok = document.execCommand('copy');
      if (!ok) throw new Error('copy failed');
    }
    showToast('Link disalin.', 'success');
  } catch {
    input.focus();
    input.select();
    showToast('Salin manual: pilih teks lalu salin.', 'error');
  }
}

function bindEvents(): void {
  byId<HTMLButtonElement>('btn-retry-load')?.addEventListener('click', () => {
    void loadSession();
  });
  byId<HTMLButtonElement>('btn-save-draft')?.addEventListener('click', () => {
    void saveDraft();
  });
  byId<HTMLButtonElement>('btn-publish')?.addEventListener('click', () => {
    void publishInvitation();
  });
  byId<HTMLButtonElement>('btn-preview')?.addEventListener('click', () => {
    togglePreview();
  });
  byId<HTMLButtonElement>('btn-preview-close')?.addEventListener('click', () => {
    closeMobilePreview();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMobilePreview();
  });
  if (typeof window.matchMedia === 'function') {
    const mobileQuery = window.matchMedia(PREVIEW_MOBILE_QUERY);
    const onLayoutChange = () => {
      if (!mobileQuery.matches) {
        const panel = byId<HTMLElement>('live-preview-panel');
        panel?.classList.remove('is-open');
        document.body.classList.remove('editor-preview-open');
        byId<HTMLButtonElement>('btn-preview')?.setAttribute('aria-expanded', 'false');
      }
    };
    if (typeof mobileQuery.addEventListener === 'function') {
      mobileQuery.addEventListener('change', onLayoutChange);
    }
  }
  byId<HTMLFormElement>('editor-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    void saveDraft();
  });
  byId<HTMLFormElement>('editor-form')?.addEventListener('input', (event) => {
    const target = event.target as HTMLInputElement | HTMLTextAreaElement | null;
    if (target && target.name === 'template_id') return;
    schedulePreviewUpdate();
  });
  byId<HTMLInputElement>('guest-name')?.addEventListener('input', () => {
    updateGuestLink();
    schedulePreviewUpdate();
  });
  byId<HTMLButtonElement>('guest-copy-btn')?.addEventListener('click', () => {
    void copyFromInput(byId<HTMLInputElement>('guest-link-input'));
  });
  byId<HTMLButtonElement>('base-copy-btn')?.addEventListener('click', () => {
    void copyFromInput(byId<HTMLInputElement>('base-link-input'));
  });
  byId<HTMLInputElement>('photo-input')?.addEventListener('change', (event) => {
    const input = event.currentTarget as HTMLInputElement;
    const files = input.files ? Array.from(input.files) : [];
    void handlePhotoUpload(files);
  });
  const form = byId<HTMLFormElement>('editor-form');
  form?.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement | null;
    if (target && target.name === 'template_id') {
      if (!target.checked) return;
      // Tema pratinjau berubah langsung tanpa menunggu PATCH selesai.
      sendPreviewNow();
      void handleTemplateChange(target.value);
      return;
    }
    schedulePreviewUpdate();
  });
}

function init(): void {
  const token = extractTokenFromHash(window.location.hash);
  if (!token) {
    // Link tidak memiliki token valid: jangan panggil API sama sekali.
    showInvalid();
    return;
  }
  state.token = token;

  const meta = document.querySelector('meta[name="kala-media-base"]');
  state.mediaBase = meta ? meta.getAttribute('content') || '' : '';

  bindEvents();
  initPreviewFrame();
  void loadSession();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
