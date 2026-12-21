import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EncodingPage from '@/app/encoding/page';
import { decodeBytes } from '@/app/lib/encoding';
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

describe('编码页面', () => {
  it('页面不出现安全级别标记，文本可完成 Base64 / Hex / URL 编解码', async () => {
    const user = userEvent.setup();
    render(<EncodingPage />);

    expect(screen.queryByTestId('security-tag')).not.toBeInTheDocument();

    const input = screen.getByTestId('encoding-input');
    const output = screen.getByTestId('encoding-output');

    await user.type(input, 'hello');
    await user.click(screen.getByTestId('encoding-encode'));
    expect(output).toHaveValue('aGVsbG8=');

    await user.clear(input);
    await user.type(input, 'aGVsbG8=');
    await user.click(screen.getByTestId('encoding-decode'));
    expect(output).toHaveValue('hello');

    await chooseAlgorithm(user, 'encoding-select', '十六进制（Hex）');
    await user.clear(input);
    await user.type(input, 'hello');
    await user.click(screen.getByTestId('encoding-encode'));
    expect(output).toHaveValue('68656c6c6f');

    await user.clear(input);
    await user.type(input, '68656c6c6f');
    await user.click(screen.getByTestId('encoding-decode'));
    expect(output).toHaveValue('hello');

    await chooseAlgorithm(user, 'encoding-select', 'URL 编码');
    await user.clear(input);
    await user.type(input, 'a b&c');
    await user.click(screen.getByTestId('encoding-encode'));
    expect(output).toHaveValue('a%20b%26c');

    await user.clear(input);
    await user.type(input, 'a%20b%26c');
    await user.click(screen.getByTestId('encoding-decode'));
    expect(output).toHaveValue('a b&c');
  });

  it('文件编码与解码可以往返并触发浏览器下载', async () => {
    const user = userEvent.setup();
    render(<EncodingPage />);

    await user.click(screen.getByRole('tab', { name: '文件编码' }));

    const content = 'file encoding e2e 你好';
    const fileInput = screen.getByTestId('encoding-file-input') as HTMLInputElement;
    await user.upload(fileInput, new File([content], 'note.txt', { type: 'text/plain' }));
    await screen.findByText(/note\.txt/);

    await user.click(screen.getByTestId('encoding-file-encode'));
    await waitFor(() => expect(capturedBlobs.length).toBe(1));

    const encodedBytes = new Uint8Array(await capturedBlobs[0].arrayBuffer());
    expect(new TextDecoder().decode(decodeBytes('base64', encodedBytes))).toBe(content);

    await user.upload(
      fileInput,
      new File([encodedBytes], 'note.txt.b64', { type: 'application/octet-stream' }),
    );
    await screen.findByText(/note\.txt\.b64/);

    await user.click(screen.getByTestId('encoding-file-decode'));
    await waitFor(() => expect(capturedBlobs.length).toBe(2));

    const decodedBytes = new Uint8Array(await capturedBlobs[1].arrayBuffer());
    expect(new TextDecoder().decode(decodedBytes)).toBe(content);
  });

  it('摘要 / 哈希标签页支持 MD5 / SHA-1 / SHA-256 / SM3', async () => {
    const user = userEvent.setup();
    render(<EncodingPage />);

    await user.click(screen.getByRole('tab', { name: '摘要 / 哈希' }));
    await user.type(screen.getByTestId('hash-input'), 'abc');
    await user.click(screen.getByTestId('hash-compute'));
    expect(screen.getByTestId('hash-output')).toHaveValue(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );

    await chooseAlgorithm(user, 'hash-select', 'MD5');
    await user.click(screen.getByTestId('hash-compute'));
    expect(screen.getByTestId('hash-output')).toHaveValue('900150983cd24fb0d6963f7d28e17f72');

    await chooseAlgorithm(user, 'hash-select', 'SHA-1');
    await user.click(screen.getByTestId('hash-compute'));
    expect(screen.getByTestId('hash-output')).toHaveValue('a9993e364706816aba3e25717850c26c9cd0d89d');

    await chooseAlgorithm(user, 'hash-select', 'SM3（国密）');
    await user.click(screen.getByTestId('hash-compute'));
    expect(screen.getByTestId('hash-output')).toHaveValue(
      '66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0',
    );
    expect(screen.queryByTestId('security-tag')).not.toBeInTheDocument();
  });
});
