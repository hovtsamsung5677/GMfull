import { Transform, TransformFnParams } from 'class-transformer';

const HTML_TAG_REGEX = /<[^>]*>/g;
const SCRIPT_TAG_REGEX = /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi;
const ON_EVENT_REGEX = /\son\w+\s*=/gi;

export function stripHtmlTags(value: string): string {
  if (typeof value !== 'string') {
    return value;
  }
  let sanitized = value.replace(SCRIPT_TAG_REGEX, '');
  sanitized = sanitized.replace(ON_EVENT_REGEX, '');
  sanitized = sanitized.replace(HTML_TAG_REGEX, '');
  return sanitized.trim();
}

export function SanitizeHtml() {
  return Transform(({ value }: TransformFnParams) => {
    if (value === null || value === undefined) {
      return value;
    }
    if (typeof value === 'string') {
      return stripHtmlTags(value);
    }
    if (Array.isArray(value)) {
      return value.map((v) => (typeof v === 'string' ? stripHtmlTags(v) : v));
    }
    return value;
  });
}

export function SanitizeHtmlOptional() {
  return Transform(({ value }: TransformFnParams) => {
    if (value === null || value === undefined || value === '') {
      return value;
    }
    if (typeof value === 'string') {
      return stripHtmlTags(value);
    }
    if (Array.isArray(value)) {
      return value.map((v) => (typeof v === 'string' ? stripHtmlTags(v) : v));
    }
    return value;
  });
}