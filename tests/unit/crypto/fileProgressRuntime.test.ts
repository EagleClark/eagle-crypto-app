import { afterEach, describe, expect, it, vi } from 'vitest';
import { encryptFileRuntime } from '@/app/lib/crypto/runtime';

const mockState = vi.hoisted(() => ({
  listener: null as null | ((event: { payload: unknown }) => void),
  unlisten: vi.fn(),
  invokeArgs: null as null | { command: string; args: Record<string, unknown> },
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (_event: string, listener: (event: { payload: unknown }) => void) => {
    mockState.listener = listener;
    return mockState.unlisten;
  }),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string, args: Record<string, unknown>) => {
    mockState.invokeArgs = { command, args };

    if (mockState.listener) {
      mockState.listener({
        payload: {
          operationId: 'other-operation',
          stage: 'read',
          progress: 1,
          processed: 0,
          total: 0,
        },
      });
      mockState.listener({
        payload: {
          operationId: args.operationId,
          stage: 'write',
          progress: 88.5,
          processed: 900,
          total: 1000,
        },
      });
    }
  }),
}));

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  mockState.listener = null;
  mockState.invokeArgs = null;
  mockState.unlisten.mockReset();
});

describe('Tauri 文件进度事件', () => {
  it('只转发当前操作 ID 的进度事件，并在结束后取消监听', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });
    const progress: unknown[] = [];

    await encryptFileRuntime(
      'aes-256-gcm',
      'password',
      'source.bin',
      'source.bin.enc',
      (item) => progress.push(item),
    );

    expect(mockState.invokeArgs?.command).toBe('crypto_encrypt_file');
    expect(mockState.invokeArgs?.args).toMatchObject({
      algorithmId: 'aes-256-gcm',
      key: 'password',
      inputPath: 'source.bin',
      outputPath: 'source.bin.enc',
    });
    expect(typeof mockState.invokeArgs?.args.operationId).toBe('string');
    expect(progress).toEqual([
      expect.objectContaining({
        stage: 'write',
        progress: 88.5,
        processed: 900,
        total: 1000,
      }),
    ]);
    expect(mockState.unlisten).toHaveBeenCalledTimes(1);
  });
});
