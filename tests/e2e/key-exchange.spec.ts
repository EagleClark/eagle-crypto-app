import { promises as fs } from 'node:fs';
import { expect, test } from '@playwright/test';
import { selectAlgorithm } from './helpers';

async function prepareSharedSecret(page: import('@playwright/test').Page) {
  await page.getByTestId('ecdh-generate-our-keypair').click();
  await expect(page.getByTestId('ecdh-our-private-key')).toHaveValue(/^[A-Za-z0-9+/=]{20,}$/);
  await expect(page.getByTestId('ecdh-our-public-key')).toHaveValue(/^[A-Za-z0-9+/=]{40,}$/);

  await page.getByTestId('ecdh-generate-peer-keypair').click();
  await expect(page.getByTestId('ecdh-peer-private-key')).toHaveValue(/^[A-Za-z0-9+/=]{20,}$/);
  await expect(page.getByTestId('ecdh-peer-public-key')).toHaveValue(/^[A-Za-z0-9+/=]{40,}$/);

  await page.getByTestId('ecdh-compute').click();
  await expect(page.getByTestId('ecdh-shared-secret-status')).toContainText('双方共享密钥一致');
  await expect(page.getByTestId('ecdh-our-shared-secret')).not.toHaveValue('');
  const ourSecret = await page.getByTestId('ecdh-our-shared-secret').inputValue();
  await expect(page.getByTestId('ecdh-peer-shared-secret')).toHaveValue(ourSecret);
}

test.describe('ECDH 密钥协商与加密', () => {
  test('双方两对密钥得到一致共享密钥，并可加密解密文本', async ({ page }) => {
    await page.goto('/key_exchange');
    await expect(page.getByText('你操作')).toBeVisible();
    await expect(page.getByText('对方操作')).toBeVisible();

    await prepareSharedSecret(page);

    await page.getByTestId('ecdh-text-plain').fill('E2E ECDH shared secret text 你好');
    await page.getByTestId('ecdh-text-encrypt').click();
    await expect(page.getByTestId('ecdh-text-cipher')).toHaveValue(/\S+/);

    await page.getByTestId('ecdh-text-decrypt').click();
    await expect(page.getByTestId('ecdh-text-output')).toHaveValue('E2E ECDH shared secret text 你好');
  });

  test('P-384 协商共享密钥后可加密解密文件', async ({ page }, testInfo) => {
    await page.goto('/key_exchange');
    await selectAlgorithm(page, 'ecdh-algorithm-select', 'ECDH P-384（安全）');
    await prepareSharedSecret(page);

    await page.getByRole('tab', { name: '文件加密 / 解密' }).click();

    const content = Buffer.from('E2E ECDH shared secret file 你好\n' + 'z'.repeat(300), 'utf8');
    const sourcePath = testInfo.outputPath('ecdh-secret-source.bin');
    await fs.writeFile(sourcePath, content);
    const fileInput = page.getByTestId('ecdh-file-input');

    await fileInput.setInputFiles(sourcePath);
    await expect(page.getByText(/ecdh-secret-source\.bin/)).toBeVisible();

    const encryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('ecdh-file-encrypt').click();
    const encryptedDownload = await encryptDownloadPromise;
    const encryptedPath = testInfo.outputPath('ecdh-secret-source.bin.enc');
    await encryptedDownload.saveAs(encryptedPath);

    await fileInput.setInputFiles(encryptedPath);
    await expect(page.getByText(/ecdh-secret-source\.bin\.enc/)).toBeVisible();

    const decryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('ecdh-file-decrypt').click();
    const decryptedDownload = await decryptDownloadPromise;
    const decryptedPath = testInfo.outputPath('ecdh-secret-decrypted.bin');
    await decryptedDownload.saveAs(decryptedPath);

    expect(await fs.readFile(decryptedPath)).toEqual(content);
  });
});
