import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TextCryptoPage from '@/app/text_crypto/page';
import { chooseAlgorithm } from '../helpers/ui';

function fixture(name: string): string {
  return readFileSync(`tests/fixtures/certs/${name}`, 'utf8');
}

describe('非对称文本加密页面', () => {
  it('SM2 生成密钥对、加密并解密', async () => {
    const user = userEvent.setup();
    render(<TextCryptoPage />);

    await chooseAlgorithm(user, 'text-algorithm-select', 'SM2（国密）（安全）');

    expect(screen.getByTestId('security-tag')).toHaveTextContent('安全');
    expect(screen.getByTestId('algorithm-security-alert')).toHaveTextContent('国家密码标准');
    expect(screen.queryByTestId('text-crypto-key')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('text-crypto-generate-keypair'));
    await waitFor(() => {
      expect((screen.getByTestId('text-crypto-public-key') as HTMLTextAreaElement).value).toMatch(
        /^04[0-9a-f]{128}$/,
      );
      expect((screen.getByTestId('text-crypto-private-key') as HTMLTextAreaElement).value).toMatch(
        /^[0-9a-f]{64}$/,
      );
    });

    await user.type(screen.getByTestId('text-crypto-plain'), 'SM2 集成测试');
    await user.click(screen.getByTestId('text-crypto-encrypt'));
    await waitFor(
      () => {
        const value = (screen.getByTestId('text-crypto-cipher') as HTMLTextAreaElement).value;
        expect(value.length).toBeGreaterThan(40);
      },
      { timeout: 15_000 },
    );

    await user.click(screen.getByTestId('text-crypto-decrypt'));
    await waitFor(
      () => expect(screen.getByTestId('text-crypto-output')).toHaveValue('SM2 集成测试'),
      { timeout: 15_000 },
    );
  });

  it('RSA-OAEP 支持导入 X.509 证书作为公钥、私钥 PEM 解密', async () => {
    const user = userEvent.setup();
    render(<TextCryptoPage />);

    await chooseAlgorithm(user, 'text-algorithm-select', 'RSA-OAEP（SHA-256，3072 位）（安全）');

    const publicInput = screen.getByTestId('text-crypto-public-key-import-input') as HTMLInputElement;
    const privateInput = screen.getByTestId('text-crypto-private-key-import-input') as HTMLInputElement;
    await user.upload(publicInput, new File([fixture('rsa-cert.pem')], 'rsa-cert.pem'));
    await user.upload(privateInput, new File([fixture('rsa-key.pem')], 'rsa-key.pem'));

    await waitFor(() => {
      expect((screen.getByTestId('text-crypto-public-key') as HTMLTextAreaElement).value).toContain(
        'BEGIN CERTIFICATE',
      );
      expect((screen.getByTestId('text-crypto-private-key') as HTMLTextAreaElement).value).toContain(
        'BEGIN PRIVATE KEY',
      );
    });

    await user.type(screen.getByTestId('text-crypto-plain'), 'RSA certificate test');
    await user.click(screen.getByTestId('text-crypto-encrypt'));
    await waitFor(
      () => {
        const value = (screen.getByTestId('text-crypto-cipher') as HTMLTextAreaElement).value;
        expect(value.length).toBeGreaterThan(100);
      },
      { timeout: 15_000 },
    );

    await user.click(screen.getByTestId('text-crypto-decrypt'));
    await waitFor(
      () => expect(screen.getByTestId('text-crypto-output')).toHaveValue('RSA certificate test'),
      { timeout: 15_000 },
    );
  });

  it('ECDH P-256 混合加密：生成密钥、加密并解密', async () => {
    const user = userEvent.setup();
    render(<TextCryptoPage />);

    await chooseAlgorithm(user, 'text-algorithm-select', 'ECDH P-256（混合加密）（安全）');
    expect(screen.getByTestId('security-tag')).toHaveTextContent('安全');

    await user.click(screen.getByTestId('text-crypto-generate-keypair'));
    await waitFor(() => {
      expect((screen.getByTestId('text-crypto-public-key') as HTMLTextAreaElement).value).toMatch(
        /^[A-Za-z0-9+/=]{80,}$/,
      );
      expect((screen.getByTestId('text-crypto-private-key') as HTMLTextAreaElement).value).toMatch(
        /^[A-Za-z0-9+/=]{40,}$/,
      );
    });

    await user.type(screen.getByTestId('text-crypto-plain'), 'ECDH hybrid integration test');
    await user.click(screen.getByTestId('text-crypto-encrypt'));
    await waitFor(
      () => {
        const value = (screen.getByTestId('text-crypto-cipher') as HTMLTextAreaElement).value;
        expect(value.length).toBeGreaterThan(80);
      },
      { timeout: 15_000 },
    );

    await user.click(screen.getByTestId('text-crypto-decrypt'));
    await waitFor(
      () => expect(screen.getByTestId('text-crypto-output')).toHaveValue('ECDH hybrid integration test'),
      { timeout: 15_000 },
    );
  });
});
