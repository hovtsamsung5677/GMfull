import { validate } from 'class-validator';
import { stripHtmlTags } from './sanitize.util';
import { NoHtmlTags } from '../validation/no-html-tags.decorator';

class HtmlPayload {
  @NoHtmlTags()
  text!: string;
}

describe('sanitize.util', () => {
  it('strips script tags with content, inline handlers and ordinary tags', () => {
    expect(stripHtmlTags('<script>alert(1)</script>Привет')).toBe('Привет');
    expect(stripHtmlTags('<img src=x onerror=alert(1)>Logo')).toBe('Logo');
    expect(stripHtmlTags('<b>Важно</b>')).toBe('Важно');
    expect(stripHtmlTags('<div onclick="x()">Текст</div>')).toBe('Текст');
  });

  it('trims whitespace and leaves plain text unchanged', () => {
    expect(stripHtmlTags('  Обычный текст  ')).toBe('Обычный текст');
    expect(stripHtmlTags('5 > 3 и 2 < 4')).toBe('5 > 3 и 2 < 4');
  });

  it('rejects HTML tags with the NoHtmlTags validator', async () => {
    const invalid = Object.assign(new HtmlPayload(), { text: '<b>Текст</b>' });
    const errors = await validate(invalid);
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('text');

    const valid = Object.assign(new HtmlPayload(), { text: 'Обычный текст' });
    await expect(validate(valid)).resolves.toHaveLength(0);
  });
});
