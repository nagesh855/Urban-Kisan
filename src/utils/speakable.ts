/**
 * Text prepared for a speech engine: Google TTS reads "UrbanKisan" as one garbled
 * word, so the brand is split into "Urban Kisan"; markdown symbols are dropped.
 */
export function speakable(text: string): string {
  return text
    .replace(/urban\s*kisan/gi, 'Urban Kisan')
    .replace(/[*#_`]/g, '')
    .trim();
}
