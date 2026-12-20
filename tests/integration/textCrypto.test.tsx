import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TextCryptoPage from '@/app/text_crypto/page';
import { chooseAlgorithm } from '../helpers/ui';

describe('文本加解密页面', () => {
  it('默认使用安全的 AES-256-GCM 完成文本加解密', async () => {
    const user = userEvent.setup();
    render(<TextCryptoPage />);

    expect(screen.getByTestId('security-tag')).toHaveTextContent('安全');
    const plainText = '集成测试文本 🔐\nsecond line';

    await user.type(screen.getByTestId('text-crypto-plain'), plainText);
    await user.type(screen.getByTestId('text-crypto-key'), 'integration-password');
    await user.click(screen.getByTestId('text-crypto-encrypt'));

    await waitFor(
      () => {
        const cipherValue = (screen.getByTestId('text-crypto-cipher') as HTMLTextAreaElement).value;
        expect(cipherValue.length).toBeGreaterThan(20);
      },
      { timeout: 15_000 },
    );

    const cipher = (screen.getByTestId('text-crypto-cipher') as HTMLTextAreaElement).value;
    expect(cipher).not.toContain(plainText);

    await user.click(screen.getByTestId('text-crypto-decrypt'));

    await waitFor(
      () => expect(screen.getByTestId('text-crypto-output')).toHaveValue(plainText),
      { timeout: 15_000 },
    );
  });

  it('切换到不安全算法后展示不安全标记并可完成加解密', async () => {
    const user = userEvent.setup();
    render(<TextCryptoPage />);

    await chooseAlgorithm(user, 'text-algorithm-select', 'AES-256-CBC（无认证）（不安全）');

    expect(screen.getByTestId('security-tag')).toHaveTextContent('不安全');
    expect(screen.getByTestId('algorithm-security-alert')).toHaveTextContent('不提供完整性校验');
    expect(screen.getByTestId('text-crypto-key')).toBeEnabled();

    await user.type(screen.getByTestId('text-crypto-plain'), 'hello');
    await user.type(screen.getByTestId('text-crypto-key'), 'integration-password');
    await user.click(screen.getByTestId('text-crypto-encrypt'));

    await waitFor(
      () => {
        const value = (screen.getByTestId('text-crypto-cipher') as HTMLTextAreaElement).value;
        expect(value.length).toBeGreaterThan(20);
      },
      { timeout: 15_000 },
    );

    await user.click(screen.getByTestId('text-crypto-decrypt'));
    await waitFor(
      () => expect(screen.getByTestId('text-crypto-output')).toHaveValue('hello'),
      { timeout: 15_000 },
    );
  });

  it('算法不匹配时给出明确错误提示', async () => {
    const user = userEvent.setup();
    render(<TextCryptoPage />);

    await user.type(screen.getByTestId('text-crypto-plain'), 'secret');
    await user.type(screen.getByTestId('text-crypto-key'), 'integration-password');
    await user.click(screen.getByTestId('text-crypto-encrypt'));

    await waitFor(
      () => {
        const cipherValue = (screen.getByTestId('text-crypto-cipher') as HTMLTextAreaElement).value;
        expect(cipherValue.length).toBeGreaterThan(20);
      },
      { timeout: 15_000 },
    );

    await chooseAlgorithm(user, 'text-algorithm-select', 'XChaCha20-Poly1305（安全）');
    await user.click(screen.getByTestId('text-crypto-decrypt'));

    expect(await screen.findByText(/密文使用的算法是「AES-256-GCM」/)).toBeInTheDocument();
  });
});
