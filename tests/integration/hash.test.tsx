import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HashPage from '@/app/hash/page';
import { chooseAlgorithm } from '../helpers/ui';

describe('摘要 / 哈希页面', () => {
  it('支持 MD5 / SHA-1 / SHA-256 / SM3 并标注安全级别', async () => {
    const user = userEvent.setup();
    render(<HashPage />);

    expect(screen.getByTestId('security-tag')).toHaveTextContent('安全');

    await user.type(screen.getByTestId('hash-input'), 'abc');
    await user.click(screen.getByTestId('hash-compute'));
    expect(screen.getByTestId('hash-output')).toHaveValue(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );

    await chooseAlgorithm(user, 'hash-select', 'MD5（不安全）');
    expect(screen.getByTestId('security-tag')).toHaveTextContent('不安全');
    await user.click(screen.getByTestId('hash-compute'));
    expect(screen.getByTestId('hash-output')).toHaveValue('900150983cd24fb0d6963f7d28e17f72');

    await chooseAlgorithm(user, 'hash-select', 'SHA-1（不安全）');
    await user.click(screen.getByTestId('hash-compute'));
    expect(screen.getByTestId('hash-output')).toHaveValue('a9993e364706816aba3e25717850c26c9cd0d89d');

    await chooseAlgorithm(user, 'hash-select', 'SM3（国密）（安全）');
    expect(screen.getByTestId('security-tag')).toHaveTextContent('安全');
    await user.click(screen.getByTestId('hash-compute'));
    expect(screen.getByTestId('hash-output')).toHaveValue(
      '66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0',
    );
  });

  it('可以选择文件并计算文件摘要', async () => {
    const user = userEvent.setup();
    render(<HashPage />);

    await user.click(screen.getByRole('tab', { name: '文件摘要' }));
    const content = 'file hash integration 你好';
    const fileInput = document.getElementById('hash-file-input') as HTMLInputElement;
    await user.upload(fileInput, new File([content], 'hash-note.txt', { type: 'text/plain' }));

    await waitFor(() =>
      expect((screen.getByTestId('hash-selected-file-name') as HTMLInputElement).value).toContain('hash-note.txt'),
    );

    await user.click(screen.getByTestId('hash-file-compute'));
    await waitFor(() =>
      expect(screen.getByTestId('hash-file-output')).toHaveValue(
        createHash('sha256').update(content).digest('hex'),
      ),
    );
  });
});
