import { base64Decode, base64Encode } from '../crypto/bytes';

export interface PickedFile {
  name: string;
  /** 浏览器模式下直接携带文件内容；桌面端按路径处理时可以不读取内容。 */
  bytes?: Uint8Array;
  /** 桌面端选中的文件绝对路径，可用于 Rust 直接读写。 */
  path?: string;
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

/** 是否运行在 Tauri 桌面 WebView 中。浏览器预览 / E2E 测试返回 false。 */
export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function fileNameFromPath(path: string): string {
  const segments = path.split(/[\\/]/).filter(Boolean);

  return segments[segments.length - 1] ?? 'file';
}

/** 通过 Rust 命令读取任意路径的文件。 */
export async function readTauriFile(path: string): Promise<Uint8Array> {
  const { invoke } = await import('@tauri-apps/api/core');
  const base64 = await invoke<string>('read_file_base64', { path });

  return base64Decode(base64);
}

/** 桌面端：弹出系统文件选择框，只返回路径，不读取大文件内容。 */
export async function pickTauriFilePath(): Promise<PickedFile | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({
    multiple: false,
    directory: false,
  });

  if (typeof selected !== 'string') {
    return null;
  }

  return {
    name: fileNameFromPath(selected),
    path: selected,
  };
}

/** 桌面端：弹出系统文件选择框并读取内容（用于编码等需要字节的场景）。 */
export async function pickTauriFile(): Promise<PickedFile | null> {
  const picked = await pickTauriFilePath();

  if (!picked?.path) {
    return picked;
  }

  return {
    ...picked,
    bytes: await readTauriFile(picked.path),
  };
}

export async function readBrowserFile(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

/** 桌面端：只弹出保存对话框，返回目标路径。 */
export async function pickTauriSavePath(
  suggestedName: string,
  filters?: FileFilter[],
): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }

  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({
    defaultPath: suggestedName,
    filters,
  });

  return path ?? null;
}

/**
 * 保存字节内容：
 * - 桌面端：弹出系统保存框，调用 Rust 命令原子写入；
 * - 浏览器：创建 Blob 并触发下载。
 * 用户取消时返回 null。
 */
export async function saveBytes(
  bytes: Uint8Array,
  suggestedName: string,
  filters?: FileFilter[],
): Promise<string | null> {
  if (isTauriRuntime()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({
      defaultPath: suggestedName,
      filters,
    });

    if (!path) {
      return null;
    }

    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('write_file_base64', {
      path,
      contents: base64Encode(bytes),
    });

    return path;
  }

  triggerBrowserDownload(bytes, suggestedName);

  return suggestedName;
}

export function triggerBrowserDownload(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  // 在下一个事件循环释放，避免部分浏览器在下载尚未开始时失效。
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 为加密/解密结果生成更直观的默认文件名。 */
export function buildOutputFileName(sourceName: string, mode: 'encrypt' | 'decrypt'): string {
  if (mode === 'encrypt') {
    return `${sourceName}.enc`;
  }

  return sourceName.endsWith('.enc')
    ? sourceName.slice(0, -'.enc'.length)
    : `decrypted-${sourceName}`;
}
