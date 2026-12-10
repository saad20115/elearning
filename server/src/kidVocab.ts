// Pictures the app has illustrations for. Kid picture turns may only use
// these keys; anything else the model invents is dropped.
export interface PictureWord {
  key: string;
  en: string;
  ar: string;
  topic: string;
}

export const PICTURE_WORDS: readonly PictureWord[] = [
  { key: 'apple', en: 'apple', ar: 'تفاحة', topic: 'food' },
  { key: 'banana', en: 'banana', ar: 'موزة', topic: 'food' },
  { key: 'car', en: 'car', ar: 'سيارة', topic: 'things' },
  { key: 'cat', en: 'cat', ar: 'قطة', topic: 'animals' },
];

export const PICTURE_KEYS: ReadonlySet<string> = new Set(PICTURE_WORDS.map((w) => w.key));

/** Topics offered to parents; the kid conversation stays inside the chosen ones. */
export const KID_TOPICS: readonly { key: string; ar: string }[] = [
  { key: 'colors', ar: 'الألوان' },
  { key: 'animals', ar: 'الحيوانات' },
  { key: 'food', ar: 'الطعام' },
  { key: 'family', ar: 'العائلة' },
  { key: 'school', ar: 'المدرسة' },
  { key: 'body', ar: 'الجسم' },
  { key: 'numbers', ar: 'الأرقام' },
  { key: 'things', ar: 'الأشياء حولنا' },
];

export const DEFAULT_KID_TOPICS: readonly string[] = ['colors', 'animals', 'food', 'family', 'things'];
