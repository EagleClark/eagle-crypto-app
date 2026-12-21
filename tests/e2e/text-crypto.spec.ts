import { expect, test } from '@playwright/test';
import { selectAlgorithm } from './helpers';

test.describe('文本加解密', () => {
  test('AES-256-GCM 加密、错误口令提示与解密还原', async ({ page }) => {
    await page.goto('/text_crypto');

    await expect(page.getByTestId('security-tag')).toHaveText('安全');
    const plain = 'E2E 文本 🔐\nsecond line';
    const password = 'correct horse battery staple';

    await page.getByTestId('text-crypto-plain').fill(plain);
    await page.getByTestId('text-crypto-key').fill(password);
    await page.getByTestId('text-crypto-encrypt').click();

    await expect(page.getByTestId('text-crypto-cipher')).toHaveValue(/\S+/);
    const cipher = await page.getByTestId('text-crypto-cipher').inputValue();
    expect(cipher).not.toContain(plain);

    await page.getByTestId('text-crypto-key').fill('wrong password');
    await page.getByTestId('text-crypto-decrypt').click();
    await expect(page.getByText(/解密失败/).last()).toBeVisible();

    await page.getByTestId('text-crypto-key').fill(password);
    await page.getByTestId('text-crypto-decrypt').click();
    await expect(page.getByTestId('text-crypto-output')).toHaveValue(plain);
  });

  test('选择不安全算法后明确标记为不安全（AES-256-CBC）', async ({ page }) => {
    await page.goto('/text_crypto');

    await selectAlgorithm(page, 'text-algorithm-select', 'AES-256-CBC（无认证）（不安全）');
    await expect(page.getByTestId('security-tag')).toHaveText('不安全');
    await expect(page.getByTestId('algorithm-security-alert')).toContainText('不提供完整性校验');
    await expect(page.getByTestId('text-crypto-key')).toBeEnabled();

    await page.getByTestId('text-crypto-plain').fill('insecure cipher test');
    await page.getByTestId('text-crypto-key').fill('e2e-insecure-password');
    await page.getByTestId('text-crypto-encrypt').click();
    await expect(page.getByTestId('text-crypto-cipher')).toHaveValue(/\S+/);

    await page.getByTestId('text-crypto-decrypt').click();
    await expect(page.getByTestId('text-crypto-output')).toHaveValue('insecure cipher test');
  });

  test('密文算法与当前选择不一致时给出提示', async ({ page }) => {
    await page.goto('/text_crypto');

    await page.getByTestId('text-crypto-plain').fill('secret');
    await page.getByTestId('text-crypto-key').fill('e2e-password');
    await page.getByTestId('text-crypto-encrypt').click();
    await expect(page.getByTestId('text-crypto-cipher')).toHaveValue(/\S+/);

    await selectAlgorithm(page, 'text-algorithm-select', 'XChaCha20-Poly1305（安全）');
    await page.getByTestId('text-crypto-decrypt').click();
    await expect(page.getByText(/密文使用的算法是「AES-256-GCM」/)).toBeVisible();
  });

  test('SM2 国密非对称加密：生成密钥、加密并解密', async ({ page }) => {
    await page.goto('/text_crypto');

    await selectAlgorithm(page, 'text-algorithm-select', 'SM2（国密）（安全）');
    await expect(page.getByTestId('security-tag')).toHaveText('安全');
    await expect(page.getByTestId('text-crypto-key')).toHaveCount(0);

    await page.getByTestId('text-crypto-generate-keypair').click();
    await expect(page.getByTestId('text-crypto-public-key')).toHaveValue(/^04[0-9a-f]{128}$/);
    await expect(page.getByTestId('text-crypto-private-key')).toHaveValue(/^[0-9a-f]{64}$/);

    await page.getByTestId('text-crypto-plain').fill('E2E SM2 国密加密 🔐');
    await page.getByTestId('text-crypto-encrypt').click();
    await expect(page.getByTestId('text-crypto-cipher')).toHaveValue(/\S+/);

    await page.getByTestId('text-crypto-decrypt').click();
    await expect(page.getByTestId('text-crypto-output')).toHaveValue('E2E SM2 国密加密 🔐');
  });

  test('ECDH P-256 混合加密：生成密钥、加密并解密', async ({ page }) => {
    await page.goto('/text_crypto');

    await selectAlgorithm(page, 'text-algorithm-select', 'ECDH P-256（混合加密）（安全）');
    await expect(page.getByTestId('security-tag')).toHaveText('安全');

    await page.getByTestId('text-crypto-generate-keypair').click();
    await expect(page.getByTestId('text-crypto-public-key')).toHaveValue(/^[A-Za-z0-9+/=]{80,}$/);
    await expect(page.getByTestId('text-crypto-private-key')).toHaveValue(/^[A-Za-z0-9+/=]{40,}$/);

    await page.getByTestId('text-crypto-plain').fill('E2E ECDH hybrid 你好');
    await page.getByTestId('text-crypto-encrypt').click();
    await expect(page.getByTestId('text-crypto-cipher')).toHaveValue(/\S+/);

    await page.getByTestId('text-crypto-decrypt').click();
    await expect(page.getByTestId('text-crypto-output')).toHaveValue('E2E ECDH hybrid 你好');
  });
});
