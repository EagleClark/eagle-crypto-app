import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FileCryptoPage from '@/app/file_crypto/page';
import { decryptBytes } from '@/app/lib/crypto';
import { chooseAlgorithm } from '../helpers/ui';

const capturedBlobs: Blob[] = [];

beforeEach(() => {
  capturedBlobs.length = 0;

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

describe('文件加解密页面', () => {
  it('未选择文件时给出校验提示', async () => {
    const user = userEvent.setup();
    render(<FileCryptoPage />);

    await user.click(screen.getByTestId('file-crypto-encrypt'));
    expect(await screen.findByText('请选择文件')).toBeInTheDocument();
  });

  it('在浏览器模式下选择文件、加密并解密还原', async () => {
    const user = userEvent.setup();
    const { container } = render(<FileCryptoPage />);
    const content = '文件加解密集成测试 🔐\nsecond line';
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    expect(input).not.toBeNull();
    expect(input.id).toBe('file-crypto-input');

    await user.upload(input, new File([content], 'note.txt', { type: 'text/plain' }));
    await waitFor(() =>
      expect((screen.getByTestId('selected-file-name') as HTMLInputElement).value).toContain('note.txt'),
    );

    await chooseAlgorithm(user, 'file-algorithm-select', 'AES-256-CBC（无认证）（不安全）');
    expect(screen.getByTestId('security-tag')).toHaveTextContent('不安全');
    expect(screen.getByTestId('file-crypto-key')).toBeEnabled();
    await user.type(screen.getByTestId('file-crypto-key'), 'integration-file-password');

    await user.click(screen.getByTestId('file-crypto-encrypt'));
    await waitFor(() => expect(capturedBlobs.length).toBe(1));

    const encryptedBytes = new Uint8Array(await capturedBlobs[0].arrayBuffer());
    expect(Array.from(decryptBytes('aes-256-cbc', encryptedBytes, 'integration-file-password'))).toEqual(
      Array.from(new TextEncoder().encode(content)),
    );

    const secondInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(
      secondInput,
      new File([encryptedBytes], 'note.txt.enc', { type: 'application/octet-stream' }),
    );
    await waitFor(() =>
      expect((screen.getByTestId('selected-file-name') as HTMLInputElement).value).toContain('note.txt.enc'),
    );

    await user.type(screen.getByTestId('file-crypto-key'), 'integration-file-password');
    await user.click(screen.getByTestId('file-crypto-decrypt'));
    await waitFor(() => expect(capturedBlobs.length).toBe(2), { timeout: 15_000 });

    const decryptedBytes = new Uint8Array(await capturedBlobs[1].arrayBuffer());
    expect(new TextDecoder().decode(decryptedBytes)).toBe(content);
  });
});
