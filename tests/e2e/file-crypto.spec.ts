import { promises as fs } from 'node:fs';
import { expect, test } from '@playwright/test';
import { selectAlgorithm } from './helpers';

test.describe('文件加解密', () => {
  test('AES-256-GCM 加密、错误口令提示与解密还原', async ({ page }, testInfo) => {
    await page.goto('/file_crypto');

    const sourceBytes = Buffer.concat([
      Buffer.from('eagle file crypto e2e 你好\n'),
      Buffer.from(Array.from({ length: 600 }, (_, index) => index % 256)),
    ]);
    const sourcePath = testInfo.outputPath('source.bin');
    await fs.writeFile(sourcePath, sourceBytes);

    const input = page.locator('#file-crypto-input');
    const keyInput = page.getByTestId('file-crypto-key');
    const password = 'e2e-file-password';

    await input.setInputFiles(sourcePath);
    await expect(page.getByTestId('selected-file-name')).toHaveValue(/source\.bin/);
    await keyInput.fill(password);

    const encryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('file-crypto-encrypt').click();
    const encryptedDownload = await encryptDownloadPromise;
    const encryptedPath = testInfo.outputPath('source.bin.enc');
    await encryptedDownload.saveAs(encryptedPath);
    expect(encryptedDownload.suggestedFilename()).toBe('source.bin.enc');

    const encryptedBytes = await fs.readFile(encryptedPath);
    expect(encryptedBytes.subarray(0, 3).toString('utf8')).toBe('EC2');

    await input.setInputFiles(encryptedPath);
    await expect(page.getByTestId('selected-file-name')).toHaveValue(/source\.bin\.enc/);

    await keyInput.fill('wrong password');
    await page.getByTestId('file-crypto-decrypt').click();
    await expect(page.getByText(/解密失败/).last()).toBeVisible();

    await keyInput.fill(password);
    const decryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('file-crypto-decrypt').click();
    const decryptedDownload = await decryptDownloadPromise;
    const decryptedPath = testInfo.outputPath('decrypted.bin');
    await decryptedDownload.saveAs(decryptedPath);

    expect(await fs.readFile(decryptedPath)).toEqual(sourceBytes);
    expect(decryptedDownload.suggestedFilename()).toBe('source.bin');
  });

  test('不安全算法明确标记为不安全（AES-256-CBC）且可往返', async ({ page }, testInfo) => {
    await page.goto('/file_crypto');

    await selectAlgorithm(page, 'file-algorithm-select', 'AES-256-CBC（无认证）（不安全）');
    await expect(page.getByTestId('security-tag')).toHaveText('不安全');
    await expect(page.getByTestId('file-crypto-key')).toBeEnabled();
    await page.getByTestId('file-crypto-key').fill('e2e-insecure-file-password');

    const content = 'base64 file e2e content';
    const sourcePath = testInfo.outputPath('plain.txt');
    await fs.writeFile(sourcePath, content);
    const input = page.locator('#file-crypto-input');

    await input.setInputFiles(sourcePath);
    await expect(page.getByTestId('selected-file-name')).toHaveValue(/plain\.txt/);

    const encryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('file-crypto-encrypt').click();
    const encryptedDownload = await encryptDownloadPromise;
    const encryptedPath = testInfo.outputPath('plain.txt.enc');
    await encryptedDownload.saveAs(encryptedPath);

    await input.setInputFiles(encryptedPath);
    await expect(page.getByTestId('selected-file-name')).toHaveValue(/plain\.txt\.enc/);

    await page.getByTestId('file-crypto-key').fill('e2e-insecure-file-password');
    const decryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('file-crypto-decrypt').click();
    const decryptedDownload = await decryptDownloadPromise;
    const decryptedPath = testInfo.outputPath('plain-decrypted.txt');
    await decryptedDownload.saveAs(decryptedPath);

    expect(await fs.readFile(decryptedPath, 'utf8')).toBe(content);
  });

  test('SM2 非对称文件加密与解密往返', async ({ page }, testInfo) => {
    await page.goto('/file_crypto');

    await selectAlgorithm(page, 'file-algorithm-select', 'SM2（国密）（安全）');
    await expect(page.getByTestId('security-tag')).toHaveText('安全');

    await page.getByTestId('file-crypto-generate-keypair').click();
    await expect(page.getByTestId('file-crypto-public-key')).toHaveValue(/^04[0-9a-f]{128}$/);
    await expect(page.getByTestId('file-crypto-private-key')).toHaveValue(/^[0-9a-f]{64}$/);

    const content = Buffer.from('SM2 file e2e 你好\n' + 'x'.repeat(600), 'utf8');
    const sourcePath = testInfo.outputPath('sm2-source.bin');
    await fs.writeFile(sourcePath, content);
    const input = page.locator('#file-crypto-input');

    await input.setInputFiles(sourcePath);
    await expect(page.getByTestId('selected-file-name')).toHaveValue(/sm2-source\.bin/);

    const encryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('file-crypto-encrypt').click();
    const encryptedDownload = await encryptDownloadPromise;
    const encryptedPath = testInfo.outputPath('sm2-source.bin.enc');
    await encryptedDownload.saveAs(encryptedPath);

    await input.setInputFiles(encryptedPath);
    await expect(page.getByTestId('selected-file-name')).toHaveValue(/sm2-source\.bin\.enc/);

    const decryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('file-crypto-decrypt').click();
    const decryptedDownload = await decryptDownloadPromise;
    const decryptedPath = testInfo.outputPath('sm2-decrypted.bin');
    await decryptedDownload.saveAs(decryptedPath);

    expect(await fs.readFile(decryptedPath)).toEqual(content);
  });

  test('ECDH P-384 混合加密文件往返', async ({ page }, testInfo) => {
    await page.goto('/file_crypto');

    await selectAlgorithm(page, 'file-algorithm-select', 'ECDH P-384（混合加密）（安全）');
    await expect(page.getByTestId('security-tag')).toHaveText('安全');

    await page.getByTestId('file-crypto-generate-keypair').click();
    await expect(page.getByTestId('file-crypto-public-key')).toHaveValue(/^[A-Za-z0-9+/=]{100,}$/);
    await expect(page.getByTestId('file-crypto-private-key')).toHaveValue(/^[A-Za-z0-9+/=]{60,}$/);

    const content = Buffer.from('ECDH file e2e 你好\n' + 'y'.repeat(500), 'utf8');
    const sourcePath = testInfo.outputPath('ecdh-source.bin');
    await fs.writeFile(sourcePath, content);
    const input = page.locator('#file-crypto-input');

    await input.setInputFiles(sourcePath);
    await expect(page.getByTestId('selected-file-name')).toHaveValue(/ecdh-source\.bin/);

    const encryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('file-crypto-encrypt').click();
    const encryptedDownload = await encryptDownloadPromise;
    const encryptedPath = testInfo.outputPath('ecdh-source.bin.enc');
    await encryptedDownload.saveAs(encryptedPath);

    await input.setInputFiles(encryptedPath);
    await expect(page.getByTestId('selected-file-name')).toHaveValue(/ecdh-source\.bin\.enc/);

    const decryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('file-crypto-decrypt').click();
    const decryptedDownload = await decryptDownloadPromise;
    const decryptedPath = testInfo.outputPath('ecdh-decrypted.bin');
    await decryptedDownload.saveAs(decryptedPath);

    expect(await fs.readFile(decryptedPath)).toEqual(content);
  });
});
