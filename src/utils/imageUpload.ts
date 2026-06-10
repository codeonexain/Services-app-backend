import fs from 'fs';

const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP_RIFF = Buffer.from([0x52, 0x49, 0x46, 0x46]);
const WEBP_MAGIC = Buffer.from([0x57, 0x45, 0x42, 0x50]);

export function validateImageFileBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 12) return false;

  if (buffer.subarray(0, 3).equals(JPEG)) return true;

  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG)) return true;

  if (
    buffer.subarray(0, 4).equals(WEBP_RIFF) &&
    buffer.subarray(8, 12).equals(WEBP_MAGIC)
  ) {
    return true;
  }

  return false;
}

export function validateImageFilePath(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buffer = Buffer.alloc(12);
    fs.readSync(fd, buffer, 0, 12, 0);
    fs.closeSync(fd);
    return validateImageFileBuffer(buffer);
  } catch {
    return false;
  }
}

export function deleteFileIfExists(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup errors
  }
}

export function cleanupUploadedFiles(
  files: Array<{ path: string } | null | undefined>
): void {
  for (const file of files) {
    if (file?.path) deleteFileIfExists(file.path);
  }
}
