import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FileCryptoPage from '@/app/file_crypto/page';
import { encryptBytesRuntime } from '@/app/lib/crypto/runtime';

vi.mock('@/app/lib/crypto/runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/lib/crypto/runtime')>();

  return {
    ...actual,
    encryptBytesRuntime: vi.fn(),
    decryptBytesRuntime: vi.fn(),
  };
});

const encryptBytesMock = vi.mocked(encryptBytesRuntime);
const capturedBlobs: Blob[] = [];

beforeEach(() => {
  capturedBlobs.length = 0;
  encryptBytesMock.mockReset();

  if (typeof URL.createObjectURL !== 'function') {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: () => 'blob:placeholder',
    });
  }

  if (typeof URL.revokeObjectURL !== 'function') {
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: () => {},
    });
  }

  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    capturedBlobs.push(blob as Blob);
    return `blob:mock-${capturedBlobs.length}`;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

describe('文件处理进度', () => {
  it('加密期间展示真实的阶段进度', async () => {
    let resolveEncrypt: ((bytes: Uint8Array) => void) | undefined;
    encryptBytesMock.mockImplementation(
      () => new Promise<Uint8Array>((resolve) => {
        resolveEncrypt = resolve;
      }),
    );

    const user = userEvent.setup();
    const { container } = render(<FileCryptoPage />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    await user.upload(input, new File(['progress test'], 'progress.txt'));
    await waitFor(() =>
      expect((screen.getByTestId('selected-file-name') as HTMLInputElement).value).toContain(
        'progress.txt',
      ),
    );
    await user.type(screen.getByTestId('file-crypto-key'), 'progress-password');
    await user.click(screen.getByTestId('file-crypto-encrypt'));

    await waitFor(() => expect(encryptBytesMock).toHaveBeenCalled());
    expect(await screen.findByTestId('file-crypto-progress')).toBeInTheDocument();
    expect(screen.getByTestId('file-crypto-progress-stage')).toHaveTextContent('正在加密');
    expect(screen.getByTestId('file-crypto-progress-percent')).toHaveTextContent('10%');

    await act(async () => {
      resolveEncrypt?.(new Uint8Array([1, 2, 3]));
    });

    await waitFor(() => expect(capturedBlobs.length).toBe(1));
  });
});
