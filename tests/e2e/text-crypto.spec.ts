import { expect, test } from '@playwright/test';
import { selectAlgorithm } from './helpers';

test.describe('文本加解密', () => {
  test('AES-256-GCM 加密、错误口令提示与解密还原', async ({ page }) => {
    await page.goto('/text_crypto', { waitUntil: 'networkidle' });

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

  test('选择不安全算法后明确标记为不安全（Base64）', async ({ page }) => {
    await page.goto('/text_crypto', { waitUntil: 'networkidle' });

    await selectAlgorithm(page, 'text-algorithm-select', 'Base64 编码（不安全）');
    await expect(page.getByTestId('security-tag')).toHaveText('不安全');
    await expect(page.getByTestId('algorithm-security-alert')).toContainText('只是编码而非加密');
    await expect(page.getByTestId('text-crypto-key')).toBeDisabled();

    await page.getByTestId('text-crypto-plain').fill('hello');
    await page.getByTestId('text-crypto-encrypt').click();
    await expect(page.getByTestId('text-crypto-cipher')).toHaveValue('aGVsbG8=');

    await page.getByTestId('text-crypto-decrypt').click();
    await expect(page.getByTestId('text-crypto-output')).toHaveValue('hello');
  });

  test('密文算法与当前选择不一致时给出提示', async ({ page }) => {
    await page.goto('/text_crypto', { waitUntil: 'networkidle' });

    await page.getByTestId('text-crypto-plain').fill('secret');
    await page.getByTestId('text-crypto-key').fill('e2e-password');
    await page.getByTestId('text-crypto-encrypt').click();
    await expect(page.getByTestId('text-crypto-cipher')).toHaveValue(/\S+/);

    await selectAlgorithm(page, 'text-algorithm-select', 'XChaCha20-Poly1305（安全）');
    await page.getByTestId('text-crypto-decrypt').click();
    await expect(page.getByText(/密文使用的算法是「AES-256-GCM」/)).toBeVisible();
  });
});
