/**
 * Skrip form RSVP publik Undangan Digital Kala (Fase 4).
 *
 * - Validasi klien ringan (mirror server) + pesan error generik Bahasa Indonesia.
 * - Mengirim JSON ke `/undangan/api/rsvp` same-origin (`credentials: 'omit'`,
 *   `cache: 'no-store'`), tanpa menyimpan data di storage.
 * - Sukses → reset form, tampilkan pesan, lalu reload agar daftar SSR terbaru tampil.
 * - Semua manipulasi teks memakai textContent (tanpa injeksi HTML mentah).
 * - Tanpa logging; body RSVP tidak pernah dilog.
 */
import { mapRsvpHttpError, validateRsvpClientInput } from '../lib/invitations/rsvp';

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function setText(el: HTMLElement | null, text: string): void {
  if (el) el.textContent = text;
}

function setFieldErrors(errors: Record<string, string>): void {
  document.querySelectorAll<HTMLElement>('[data-rsvp-error]').forEach((el) => {
    const key = el.dataset.rsvpError || '';
    el.textContent = errors[key] || '';
  });
}

function setStatus(message: string, kind: 'info' | 'success' | 'error' = 'info'): void {
  const status = byId<HTMLParagraphElement>('rsvp-status');
  if (!status) return;
  status.textContent = message;
  status.className = `rsvp-status rsvp-status--${kind}`;
}

function readTurnstileToken(): string {
  const input = document.querySelector<HTMLInputElement>(
    '#rsvp-turnstile input[name="cf-turnstile-response"]'
  );
  return input && typeof input.value === 'string' ? input.value.trim() : '';
}

function initRsvpForm(): void {
  const form = byId<HTMLFormElement>('rsvp-form');
  if (!form || form.dataset.rsvpBound === '1') return;
  form.dataset.rsvpBound = '1';

  const submitButton = byId<HTMLButtonElement>('rsvp-submit');
  let busy = false;
  const defaultButtonLabel = submitButton ? submitButton.textContent || 'Kirim RSVP' : 'Kirim RSVP';

  const setBusy = (value: boolean) => {
    busy = value;
    if (submitButton) {
      submitButton.disabled = value;
      submitButton.textContent = value ? 'Mengirim…' : defaultButtonLabel;
    }
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;

    const nameInput = form.querySelector<HTMLInputElement>('input[name="guest_name"]');
    const messageInput = form.querySelector<HTMLTextAreaElement>('textarea[name="message"]');
    const consentInput = form.querySelector<HTMLInputElement>('input[name="consent"]');
    const websiteInput = form.querySelector<HTMLInputElement>('input[name="website"]');
    const slugInput = form.querySelector<HTMLInputElement>('input[name="slug"]');
    const attendanceInput = form.querySelector<HTMLInputElement>(
      'input[name="attendance"]:checked'
    );

    const guestName = nameInput ? nameInput.value : '';
    const message = messageInput ? messageInput.value : '';
    const attendance = attendanceInput ? attendanceInput.value : '';
    const consent = Boolean(consentInput && consentInput.checked);
    const website = websiteInput ? websiteInput.value : '';
    const slug = (slugInput ? slugInput.value : form.dataset.slug || '').trim();

    const validation = validateRsvpClientInput({
      guest_name: guestName,
      attendance,
      message,
      consent,
    });
    setFieldErrors(validation.fieldErrors);
    if (!validation.valid) {
      setStatus('Periksa kembali isian Anda.', 'error');
      return;
    }

    let turnstileToken = '';
    if (byId('rsvp-turnstile')) {
      turnstileToken = readTurnstileToken();
      if (!turnstileToken) {
        setStatus('Silakan selesaikan verifikasi keamanan terlebih dahulu.', 'error');
        return;
      }
    }

    const payload: Record<string, unknown> = {
      slug,
      guest_name: validation.normalized.guest_name,
      attendance: validation.normalized.attendance,
      message: validation.normalized.message,
      consent: true,
      website,
    };
    if (turnstileToken) payload.turnstile_token = turnstileToken;

    void (async () => {
      setBusy(true);
      setStatus('Mengirim RSVP…', 'info');
      try {
        const res = await fetch('/undangan/api/rsvp', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
        });

        let parsed: any = null;
        try {
          parsed = await res.json();
        } catch {
          parsed = null;
        }

        if (!res.ok || !parsed || parsed.status !== 'ok') {
          setStatus(mapRsvpHttpError(res.status), 'error');
          setBusy(false);
          return;
        }

        form.reset();
        setFieldErrors({});
        setStatus('Terima kasih! RSVP Anda telah terkirim.', 'success');
        if (submitButton) submitButton.textContent = 'Terkirim';
        window.setTimeout(() => {
          window.location.reload();
        }, 700);
      } catch {
        setStatus(mapRsvpHttpError(0), 'error');
        setBusy(false);
      }
    })();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initRsvpForm, { once: true });
} else {
  initRsvpForm();
}
