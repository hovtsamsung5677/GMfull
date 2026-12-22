import {
  composeFileName,
  normalizeExtension,
  repairFileNameEncoding,
  sanitizeFileNameBase,
} from './file-name.util';

describe('repairFileNameEncoding', () => {
  const mojibake = (value: string) => Buffer.from(value, 'utf8').toString('latin1');

  it('restores UTF-8 bytes that were decoded as Latin-1', () => {
    expect(repairFileNameEncoding(mojibake('Икно.jpg'))).toBe('Икно.jpg');
    expect(repairFileNameEncoding(mojibake('Снимок.png'))).toBe('Снимок.png');
  });

  it('leaves correct Cyrillic untouched', () => {
    expect(repairFileNameEncoding('Икно.jpg')).toBe('Икно.jpg');
  });

  it('leaves ordinary Latin-1 names untouched', () => {
    expect(repairFileNameEncoding('cafe\u00e9.jpg')).toBe('cafe\u00e9.jpg');
  });
});

describe('file name helpers', () => {
  it('preserves Cyrillic and replaces unsafe characters', () => {
    expect(sanitizeFileNameBase('Икно foto-1.png')).toBe('Икно_foto-1');
  });

  it('normalizes extensions', () => {
    expect(normalizeExtension('.JPG', 'x.png')).toBe('.jpg');
    expect(normalizeExtension(undefined, 'photo.JPG')).toBe('.jpg');
    expect(normalizeExtension(undefined, 'noext')).toBe('');
  });

  it('composes names with suffixes', () => {
    expect(composeFileName('icon', '.png', 0)).toBe('icon.png');
    expect(composeFileName('icon', '.png', 1)).toBe('icon-1.png');
  });
});
