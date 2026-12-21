import { BadRequestException } from '@nestjs/common';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/**
 * Only passive image/video/model formats are accepted. SVG and HTML are
 * intentionally not allowed: they can execute scripts when served from the
 * application origin.
 */
export const UPLOAD_MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'model/gltf-binary': '.glb',
  'model/gltf+json': '.gltf',
};

export function uploadExtensionForMime(mimeType: string): string {
  const extension = UPLOAD_MIME_EXTENSIONS[mimeType.trim().toLowerCase()];
  if (!extension) {
    throw new BadRequestException(
      `Unsupported file type. Allowed types: ${Object.keys(UPLOAD_MIME_EXTENSIONS).join(', ')}`,
    );
  }
  return extension;
}

export function uploadFileFilter(
  _request: unknown,
  file: { mimetype?: string },
  callback: (error: Error | null, acceptFile: boolean) => void,
): void {
  const mimeType = (file.mimetype ?? '').trim().toLowerCase();
  if (!UPLOAD_MIME_EXTENSIONS[mimeType]) {
    callback(new BadRequestException('Unsupported file type'), false);
    return;
  }
  callback(null, true);
}
