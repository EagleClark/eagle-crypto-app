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
    const fileInput = page.locator('#encoding-file-input');

    await fileInput.setInputFiles(sourcePath);
    await expect(page.getByTestId('encoding-selected-file-name')).toHaveValue(/encoding-note\.txt/);

    const encodeDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('encoding-file-encode').click();
    const encodedDownload = await encodeDownloadPromise;
    const encodedPath = testInfo.outputPath('encoding-note.txt.b64');
    await encodedDownload.saveAs(encodedPath);
    expect(encodedDownload.suggestedFilename()).toBe('encoding-note.txt.b64');

    await fileInput.setInputFiles(encodedPath);
    await expect(page.getByTestId('encoding-selected-file-name')).toHaveValue(/encoding-note\.txt\.b64/);

    const decodeDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('encoding-file-decode').click();
    const decodedDownload = await decodeDownloadPromise;
    const decodedPath = testInfo.outputPath('encoding-note-decoded.txt');
    await decodedDownload.saveAs(decodedPath);

    expect(await fs.readFile(decodedPath, 'utf8')).toBe(content);
  });

});
