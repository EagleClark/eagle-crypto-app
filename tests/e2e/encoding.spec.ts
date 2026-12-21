import { promises as fs } from 'node:fs';
import { expect, test } from '@playwright/test';

test.describe('编码 / 解码', () => {
  test('文本编码页面不显示安全标记，Base64 可往返', async ({ page }) => {
    await page.goto('/encoding');

    await expect(page.getByTestId('security-tag')).toHaveCount(0);

    const text = 'hello 世界';
    await page.getByTestId('encoding-input').fill(text);
    await page.getByTestId('encoding-encode').click();
    await expect(page.getByTestId('encoding-output')).toHaveValue(
      Buffer.from(text, 'utf8').toString('base64'),
    );

    const encoded = await page.getByTestId('encoding-output').inputValue();
    await page.getByTestId('encoding-input').fill(encoded);
    await page.getByTestId('encoding-decode').click();
    await expect(page.getByTestId('encoding-output')).toHaveValue(text);
  });

  test('文件编码与解码可以往返', async ({ page }, testInfo) => {
    await page.goto('/encoding');
    await page.getByRole('tab', { name: '文件编码' }).click();

    const content = 'encoding file e2e 你好';
    const sourcePath = testInfo.outputPath('encoding-note.txt');
    await fs.writeFile(sourcePath, content);
    const fileInput = page.getByTestId('encoding-file-input');

    await fileInput.setInputFiles(sourcePath);
    await expect(page.getByText(/encoding-note\.txt/)).toBeVisible();

    const encodeDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('encoding-file-encode').click();
    const encodedDownload = await encodeDownloadPromise;
    const encodedPath = testInfo.outputPath('encoding-note.txt.b64');
    await encodedDownload.saveAs(encodedPath);
    expect(encodedDownload.suggestedFilename()).toBe('encoding-note.txt.b64');

    await fileInput.setInputFiles(encodedPath);
    await expect(page.getByText(/encoding-note\.txt\.b64/)).toBeVisible();

    const decodeDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('encoding-file-decode').click();
    const decodedDownload = await decodeDownloadPromise;
    const decodedPath = testInfo.outputPath('encoding-note-decoded.txt');
    await decodedDownload.saveAs(decodedPath);

    expect(await fs.readFile(decodedPath, 'utf8')).toBe(content);
  });

  test('摘要标签页支持 MD5 / SHA-1 / SHA-256 / SM3 且不显示安全标记', async ({ page }) => {
    await page.goto('/encoding');
    await page.getByRole('tab', { name: '摘要 / 哈希' }).click();

    await page.getByTestId('hash-input').fill('abc');
    await page.getByTestId('hash-compute').click();
    await expect(page.getByTestId('hash-output')).toHaveValue(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );

    await page.getByTestId('hash-select').locator('.ant-select').click();
    await page.locator('.ant-select-item-option').filter({ hasText: 'MD5' }).first().click();
    await page.getByTestId('hash-compute').click();
    await expect(page.getByTestId('hash-output')).toHaveValue('900150983cd24fb0d6963f7d28e17f72');

    await page.getByTestId('hash-select').locator('.ant-select').click();
    await page.locator('.ant-select-item-option').filter({ hasText: 'SHA-1' }).first().click();
    await page.getByTestId('hash-compute').click();
    await expect(page.getByTestId('hash-output')).toHaveValue('a9993e364706816aba3e25717850c26c9cd0d89d');

    await page.getByTestId('hash-select').locator('.ant-select').click();
    await page.locator('.ant-select-item-option').filter({ hasText: 'SM3（国密）' }).click();
    await page.getByTestId('hash-compute').click();
    await expect(page.getByTestId('hash-output')).toHaveValue(
      '66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0',
    );
    await expect(page.getByTestId('security-tag')).toHaveCount(0);
  });
});
