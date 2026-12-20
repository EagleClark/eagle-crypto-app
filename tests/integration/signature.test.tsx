import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SignaturePage from '@/app/signature/page';
import { chooseAlgorithm } from '../helpers/ui';

describe('数字签名页面', () => {
  it('Ed25519 生成密钥、签名并验证；修改消息后验证失败', async () => {
    const user = userEvent.setup();
    render(<SignaturePage />);

    expect(screen.getByTestId('security-tag')).toHaveTextContent('安全');

    await user.click(screen.getByTestId('signature-generate-keypair'));
    await waitFor(() => {
      expect((screen.getByTestId('signature-private-key') as HTMLTextAreaElement).value.length).toBeGreaterThan(20);
      expect((screen.getByTestId('signature-public-key') as HTMLTextAreaElement).value.length).toBeGreaterThan(20);
    });

    await user.type(screen.getByTestId('signature-message'), 'sign me 世界');
    await user.click(screen.getByTestId('signature-sign'));
    await waitFor(() => {
      expect((screen.getByTestId('signature-value') as HTMLTextAreaElement).value.length).toBeGreaterThan(20);
    });

    await user.click(screen.getByTestId('signature-verify'));
    expect(await screen.findByTestId('signature-verify-result')).toHaveTextContent('签名有效');

    await user.type(screen.getByTestId('signature-message'), '!');
    await user.click(screen.getByTestId('signature-verify'));
    await waitFor(() =>
      expect(screen.getByTestId('signature-verify-result')).toHaveTextContent('签名无效'),
    );
  });

  it('HMAC 标记为不安全，使用共享密钥签名与验签', async () => {
    const user = userEvent.setup();
    render(<SignaturePage />);

    await chooseAlgorithm(user, 'signature-algorithm-select', 'HMAC-SHA256（共享密钥）（不安全）');

    expect(screen.getByTestId('security-tag')).toHaveTextContent('不安全');
    expect(screen.getByTestId('algorithm-security-alert')).toHaveTextContent('不具备不可否认性');
    expect(screen.queryByTestId('signature-public-key')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('signature-generate-keypair'));
    await waitFor(() => {
      expect((screen.getByTestId('signature-private-key') as HTMLInputElement).value.length).toBeGreaterThan(20);
    });

    await user.type(screen.getByTestId('signature-message'), 'hmac message');
    await user.click(screen.getByTestId('signature-sign'));
    await waitFor(() => {
      expect((screen.getByTestId('signature-value') as HTMLTextAreaElement).value.length).toBeGreaterThan(10);
    });

    await user.click(screen.getByTestId('signature-verify'));
    expect(await screen.findByTestId('signature-verify-result')).toHaveTextContent('签名有效');
  });
});
