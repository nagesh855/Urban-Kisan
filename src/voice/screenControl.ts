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
