import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import KeyExchangePage from '@/app/key_exchange/page';
import { chooseAlgorithm } from '../helpers/ui';

describe('ECDH 密钥协商与加密页面', () => {
  it('完整流程：两对密钥、共享密钥一致、使用共享密钥加解密文本', async () => {
    const user = userEvent.setup();
    render(<KeyExchangePage />);

    expect(screen.getByText('你操作')).toBeInTheDocument();
    expect(screen.getByText('对方操作')).toBeInTheDocument();
    expect(screen.queryByTestId('ecdh-shared-secret-status')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('ecdh-generate-our-keypair'));
    await waitFor(() => {
      expect((screen.getByTestId('ecdh-our-private-key') as HTMLTextAreaElement).value.length).toBeGreaterThan(20);
      expect((screen.getByTestId('ecdh-our-public-key') as HTMLTextAreaElement).value.length).toBeGreaterThan(40);
    });

    await user.click(screen.getByTestId('ecdh-generate-peer-keypair'));
    await waitFor(() => {
      expect((screen.getByTestId('ecdh-peer-private-key') as HTMLTextAreaElement).value.length).toBeGreaterThan(20);
      expect((screen.getByTestId('ecdh-peer-public-key') as HTMLTextAreaElement).value.length).toBeGreaterThan(40);
    });

    await user.click(screen.getByTestId('ecdh-compute'));
    await waitFor(() => {
      expect((screen.getByTestId('ecdh-our-shared-secret') as HTMLTextAreaElement).value.length).toBeGreaterThan(20);
      expect((screen.getByTestId('ecdh-peer-shared-secret') as HTMLTextAreaElement).value.length).toBeGreaterThan(20);
    });
    const ourSecret = (screen.getByTestId('ecdh-our-shared-secret') as HTMLTextAreaElement).value;
    expect((screen.getByTestId('ecdh-peer-shared-secret') as HTMLTextAreaElement).value).toBe(ourSecret);
    expect(await screen.findByTestId('ecdh-shared-secret-status')).toHaveTextContent('双方共享密钥一致');

    await user.type(screen.getByTestId('ecdh-text-plain'), 'ECDH 共享密钥文本加密测试');
    await user.click(screen.getByTestId('ecdh-text-encrypt'));
    await waitFor(
      () => {
        expect((screen.getByTestId('ecdh-text-cipher') as HTMLTextAreaElement).value.length).toBeGreaterThan(40);
      },
      { timeout: 15_000 },
    );

    await user.click(screen.getByTestId('ecdh-text-decrypt'));
    await waitFor(
      () => expect(screen.getByTestId('ecdh-text-output')).toHaveValue('ECDH 共享密钥文本加密测试'),
      { timeout: 15_000 },
    );

    await chooseAlgorithm(user, 'ecdh-content-algorithm-select', 'XChaCha20-Poly1305（安全）');
    await user.clear(screen.getByTestId('ecdh-text-plain'));
    await user.type(screen.getByTestId('ecdh-text-plain'), 'ECDH 共享密钥 XChaCha20 测试');
    await user.click(screen.getByTestId('ecdh-text-encrypt'));
    await waitFor(
      () => {
        expect((screen.getByTestId('ecdh-text-cipher') as HTMLTextAreaElement).value.length).toBeGreaterThan(40);
      },
      { timeout: 15_000 },
    );
    await user.click(screen.getByTestId('ecdh-text-decrypt'));
    await waitFor(
      () => expect(screen.getByTestId('ecdh-text-output')).toHaveValue('ECDH 共享密钥 XChaCha20 测试'),
      { timeout: 15_000 },
    );
  });
});
