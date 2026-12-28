const MAX_FILENAME_LENGTH = 120;
const MAX_BASE_LENGTH = 100;

/**
 * Multer/Express can hand back a UTF-8 filename decoded as Latin-1, which
 * turns "Икно.jpg" into "Ð˜ÐºÐ½Ð¾.jpg". Reverse that specific mojibake before
 * storing; names that already contain real Cyrillic are left untouched.
 */
export function repairFileNameEncoding(name: string): string {
  if (!name) return name;

  try {
    const repaired = Buffer.from(name, 'latin1').toString('utf8');
    if (repaired !== name && /[\u0400-\u04FF]/.test(repaired)) return repaired;
  } catch {
    // Not a latin1 -> utf8 mojibake sequence.
  }

  return name;
}

/**
 * Builds a safe storage base name from the client-supplied original name.
 * Keeps Unicode letters/numbers (so Cyrillic names survive), dots, dashes and
 * underscores; replaces everything else (path separators, spaces, control
 * characters, ...) with "_". Directory parts are dropped.
 */
export function sanitizeFileNameBase(originalName: string): string {
  const basename = originalName.split(/[/\\]/).pop() ?? '';
  const lastDot = basename.lastIndexOf('.');
  const withoutExtension = lastDot > 0 ? basename.slice(0, lastDot) : basename;

  const sanitized = withoutExtension
    .replace(/[^\p{L}\p{N}._-]/gu, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/_{2,}/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .trim();

  return sanitized.slice(0, MAX_BASE_LENGTH) || 'file';
}

/** Normalizes the server-derived (or original) extension to a safe ".ext". */
export function normalizeExtension(extension?: string, originalName?: string): string {
  const fallbackOriginalExtension = (() => {
    if (!originalName) return '';
    const basename = originalName.split(/[/\\]/).pop() ?? '';
    const lastDot = basename.lastIndexOf('.');
    return lastDot > 0 ? basename.slice(lastDot + 1) : '';
  })();

  const candidate = ((extension ?? '').trim() || fallbackOriginalExtension)
    .replace(/^\./, '')
    .toLowerCase();

  return /^[a-z0-9]{1,10}$/.test(candidate) ? `.${candidate}` : '';
}

export function composeFileName(base: string, extension: string, suffix = 0): string {
  const suffixPart = suffix > 0 ? `-${suffix}` : '';
  const maxBaseLength = Math.max(1, MAX_FILENAME_LENGTH - extension.length - suffixPart.length);
  const trimmed = base.slice(0, maxBaseLength) || 'file';
  return `${trimmed}${suffixPart}${extension}`;
}

/**
 * Имя загруженного файла всегда содержит уникальный токен. Такой URL можно
 * безопасно отдавать с Cache-Control: immutable: даже после удаления файла
 * новая загрузка с тем же исходным именем получит другой адрес и не попадёт
 * в уже закешированную браузером копию.
 */
export function composeUniqueFileName(base: string, extension: string, token: string): string {
  const suffixPart = `-${token}`;
  const maxBaseLength = Math.max(1, MAX_FILENAME_LENGTH - extension.length - suffixPart.length);
  const trimmed = base.slice(0, maxBaseLength) || 'file';
  return `${trimmed}${suffixPart}${extension}`;
}
