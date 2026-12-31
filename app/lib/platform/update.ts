export interface UpdateReleaseInfo {
  currentVersion: string;
  version: string;
  date?: string;
  body?: string;
}

export function getUpdateErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }

  if (typeof error === 'string' && error.trim()) {
    return error.trim();
  }

  return '未知错误';
}

export function formatUpdateBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }

  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${Math.round(bytes)} B`;
}

export function getUpdateDownloadPercent(
  downloadedBytes: number,
  contentLength?: number,
): number | undefined {
  if (!contentLength || contentLength <= 0) {
    return undefined;
  }

  return Math.min(100, Math.round((downloadedBytes / contentLength) * 100));
}

export function formatUpdateReleaseDate(value?: string): string | undefined {
  if (!value) {
    return undefined;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}
