import { expect, test } from '@playwright/test';
import { selectAlgorithm } from './helpers';

test.describe('数字签名', () => {
  test('Ed25519 生成密钥、签名、验证与篡改检测', async ({ page }) => {
    await page.goto('/signature');

    await expect(page.getByTestId('security-tag')).toHaveText('安全');
    await page.getByTestId('signature-generate-keypair').click();
    await expect(page.getByTestId('signature-private-key')).not.toHaveValue('');
    await expect(page.getByTestId('signature-public-key')).not.toHaveValue('');

    await page.getByTestId('signature-message').fill('E2E signature message 🔐');
    await page.getByTestId('signature-sign').click();
    await expect(page.getByTestId('signature-value')).not.toHaveValue('');

    await page.getByTestId('signature-verify').click();
    await expect(page.getByTestId('signature-verify-result')).toContainText('签名有效');

    await page.getByTestId('signature-message').fill('E2E signature message 🔐 changed');
    await page.getByTestId('signature-verify').click();
    await expect(page.getByTestId('signature-verify-result')).toContainText('签名无效');
  });

  test('HMAC 明确标记为不安全并可使用共享密钥', async ({ page }) => {
    await page.goto('/signature');

    await selectAlgorithm(page, 'signature-algorithm-select', 'HMAC-SHA256（共享密钥）（不安全）');
    await expect(page.getByTestId('security-tag')).toHaveText('不安全');
    await expect(page.getByTestId('algorithm-security-alert')).toContainText('不具备不可否认性');
    await expect(page.getByTestId('signature-public-key')).toHaveCount(0);

    await page.getByTestId('signature-generate-keypair').click();
    await expect(page.getByTestId('signature-private-key')).not.toHaveValue('');

    await page.getByTestId('signature-message').fill('hmac e2e message');
    await page.getByTestId('signature-sign').click();
    await expect(page.getByTestId('signature-value')).not.toHaveValue('');

    await page.getByTestId('signature-verify').click();
    await expect(page.getByTestId('signature-verify-result')).toContainText('签名有效');
  });

  test('SM2 数字签名可以生成密钥、签名并验证', async ({ page }) => {
    await page.goto('/signature');

    await selectAlgorithm(page, 'signature-algorithm-select', 'SM2（国密）（安全）');
    await expect(page.getByTestId('security-tag')).toHaveText('安全');

    await page.getByTestId('signature-generate-keypair').click();
    await expect(page.getByTestId('signature-private-key')).toHaveValue(/^[0-9a-f]{64}$/);
    await expect(page.getByTestId('signature-public-key')).toHaveValue(/^04[0-9a-f]{128}$/);

    await page.getByTestId('signature-message').fill('E2E SM2 signature');
    await page.getByTestId('signature-sign').click();
    await expect(page.getByTestId('signature-value')).toHaveValue(/\S+/);

    await page.getByTestId('signature-verify').click();
    await expect(page.getByTestId('signature-verify-result')).toContainText('签名有效');
  });
});
