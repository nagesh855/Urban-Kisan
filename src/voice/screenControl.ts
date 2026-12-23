/**
 * Lets the Kisan voice assistant see and press the buttons on the current screen.
 * Elements inside [data-voice-ignore] (the assistant's own avatar) are skipped.
 */

const CLICKABLE_SELECTOR = 'button, a[href], [role="button"], label';

interface Clickable {
  element: HTMLElement;
  label: string;
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function isVisible(element: HTMLElement) {
  if (element.closest('[data-voice-ignore]')) return false;
  if ((element as HTMLButtonElement).disabled) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

function visibleClickables(): Clickable[] {
  const seen = new Set<string>();
  const items: Clickable[] = [];
  document.querySelectorAll<HTMLElement>(CLICKABLE_SELECTOR).forEach((element) => {
    // A <label> counts only when it wraps an input (e.g. the "Take photo" file pickers).
    if (element.tagName === 'LABEL' && !element.querySelector('input')) return;
    if (!isVisible(element)) return;
    const label = (element.getAttribute('aria-label') || element.innerText || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    if (!label) return;
    const key = normalize(label);
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ element, label });
  });
  return items;
}

/** The labels of the buttons and links the farmer can see right now. */
export function listScreenButtons(): string[] {
  return visibleClickables().map((item) => item.label).slice(0, 60);
}

/** Press the visible button whose label best matches `label`. */
export function pressScreenButton(label: string): { ok: boolean; pressed?: string; error?: string; available?: string[] } {
  const wanted = normalize(label);
  if (!wanted) return { ok: false, error: 'No button label given.' };
  const wantedWords = wanted.split(' ');

  let best: Clickable | null = null;
  let bestScore = 0;
  for (const item of visibleClickables()) {
    const text = normalize(item.label);
    let score = 0;
    if (text === wanted) score = 100;
    else if (text.includes(wanted)) score = 80 - Math.min(30, text.length - wanted.length);
    else if (wanted.includes(text) && text.length >= 3) score = 60;
    else {
      const words = text.split(' ');
      const common = wantedWords.filter((word) => word.length > 1 && words.includes(word)).length;
      score = common ? (40 * common) / Math.max(wantedWords.length, words.length) : 0;
    }
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }

  if (!best || bestScore < 20) {
    return { ok: false, error: `No button matching "${label}" on this screen.`, available: listScreenButtons() };
  }
  best.element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  best.element.click();
  return { ok: true, pressed: best.label };
}

// ---------------------------------------------------------------- scrolling and typing

/** Scrolls the page: one screen up / down, or to the top / bottom. */
export function scrollPage(direction: string): { ok: boolean; direction: string } {
  const step = Math.round(window.innerHeight * 0.75);
  if (direction === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
  else if (direction === 'bottom') window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
  else window.scrollBy({ top: direction === 'up' ? -step : step, behavior: 'smooth' });
  return { ok: true, direction };
}

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const TYPEABLE = 'input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select';

/** Words that describe a field: its label, aria-label, placeholder or name. */
function fieldLabel(field: Field): string {
  const parts = [
    field.getAttribute('aria-label'),
    field.id ? document.querySelector(`label[for="${CSS.escape(field.id)}"]`)?.textContent : '',
    field.closest('label')?.textContent,
    'placeholder' in field ? field.placeholder : '',
    field.getAttribute('name'),
  ];
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function visibleFields(): Array<{ field: Field; label: string }> {
  const items: Array<{ field: Field; label: string }> = [];
  document.querySelectorAll<Field>(TYPEABLE).forEach((field) => {
    if (!isVisible(field as unknown as HTMLElement) || field.disabled || ('readOnly' in field && field.readOnly)) return;
    items.push({ field, label: fieldLabel(field) || field.type || 'text' });
  });
  return items;
}

/** The labels of the text boxes and dropdowns on screen. */
export function listScreenFields(): string[] {
  return visibleFields().map((item) => item.label).slice(0, 30);
}

/**
 * Types `value` into the field whose label best matches `label` (or the only / first
 * field when no label is given), the way React expects, so the page sees the change.
 */
export function fillScreenField(label: string, value: string): { ok: boolean; field?: string; error?: string; available?: string[] } {
  const fields = visibleFields();
  if (!fields.length) return { ok: false, error: 'There is no text box on this screen.' };
  const wanted = normalize(label);
  let best = wanted ? null : fields[0];
  let bestScore = 0;
  if (wanted) {
    for (const item of fields) {
      const text = normalize(item.label);
      const score = text === wanted ? 100 : text.includes(wanted) ? 70 : wanted.includes(text) && text.length >= 3 ? 50
        : wanted.split(' ').filter((w) => w.length > 1 && text.split(' ').includes(w)).length * 20;
      if (score > bestScore) {
        best = item;
        bestScore = score;
      }
    }
    if (!best && fields.length === 1) best = fields[0];
  }
  if (!best) return { ok: false, error: `No text box matching "${label}".`, available: listScreenFields() };

  const { field } = best;
  field.scrollIntoView({ block: 'center', behavior: 'smooth' });
  field.focus();
  if (field instanceof HTMLSelectElement) {
    const wantedOption = normalize(value);
    const option = [...field.options].find((o) => normalize(o.text) === wantedOption || normalize(o.value) === wantedOption)
      ?? [...field.options].find((o) => normalize(o.text).includes(wantedOption));
    if (!option) return { ok: false, error: `No option "${value}".`, available: [...field.options].map((o) => o.text) };
    field.value = option.value;
  } else {
    // React tracks the value through the native setter; set it there, then fire input.
    const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value);
  }
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
  return { ok: true, field: best.label };
}
