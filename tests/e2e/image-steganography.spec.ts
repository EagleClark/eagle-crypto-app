import { promises as fs } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

function createPng(
  width: number,
  height: number,
  pixel: (x: number, y: number, channel: number) => number,
): Buffer {
  const png = new PNG({ width, height });

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const base = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel++) {
        png.data[base + channel] = pixel(x, y, channel);
      }
    }
  }

  return PNG.sync.write(png);
}

test.describe('图片隐写', () => {
  test('图片隐写并保存，再从反隐写解析并保存还原', async ({ page }, testInfo) => {
    await page.goto('/image_steganography');

    const carrier = createPng(64, 64, (x, y, channel) =>
      channel === 3 ? 255 : (x * 3 + y * 5 + channel * 17) % 256,
    );
    const secret = createPng(8, 8, (x, y, channel) =>
      channel === 3 ? 255 : (x * 31 + y * 13 + channel * 71) % 256,
    );
    const carrierPath = testInfo.outputPath('carrier.png');
    const secretPath = testInfo.outputPath('secret.png');
    await fs.writeFile(carrierPath, carrier);
    await fs.writeFile(secretPath, secret);

    const encryptPanel = page.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    const uploads = encryptPanel.locator('input[type="file"]');

    await uploads.nth(0).setInputFiles(carrierPath);
    await uploads.nth(1).setInputFiles(secretPath);

    const encryptButton = page.getByTestId('encrypt-stego-button');
    await expect(encryptButton).toBeVisible();

    const encryptDownloadPromise = page.waitForEvent('download');
    await encryptButton.click();
    const encryptedDownload = await encryptDownloadPromise;
    const stegoPath = testInfo.outputPath('stego.png');
    await encryptedDownload.saveAs(stegoPath);

    const stegoPng = PNG.sync.read(await fs.readFile(stegoPath));
    expect(stegoPng.width).toBe(64);
    expect(stegoPng.height).toBe(64);
    for (let index = 3; index < stegoPng.data.length; index += 4) {
      expect(stegoPng.data[index]).toBe(255);
    }

    await page.getByRole('tab', { name: '图片反隐写' }).click();
    const decryptPanel = page.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    await decryptPanel.locator('input[type="file"]').first().setInputFiles(stegoPath);

    const decryptButton = page.getByTestId('decrypt-stego-button');
    await expect(decryptButton).toBeEnabled();
    await decryptButton.click();
    await expect(page.getByText('解析成功！')).toBeVisible();

    const saveButton = page.getByTestId('save-decrypted-button');
    await expect(saveButton).toBeVisible();

    const saveDownloadPromise = page.waitForEvent('download');
    await saveButton.click();
    const savedDownload = await saveDownloadPromise;
    const savedPath = testInfo.outputPath('decrypted-secret.png');
    await savedDownload.saveAs(savedPath);

    const resultPng = PNG.sync.read(await fs.readFile(savedPath));
    const secretPng = PNG.sync.read(secret);
    expect(resultPng.width).toBe(8);
    expect(resultPng.height).toBe(8);
    expect(Array.from(resultPng.data)).toEqual(Array.from(secretPng.data));
  });

  test('可以隐藏文本，并支持 AES-256-GCM 口令加密解析', async ({ page }, testInfo) => {
    await page.goto('/image_steganography');

    const carrier = createPng(128, 128, (x, y, channel) =>
      channel === 3 ? 255 : (x * 3 + y * 5 + channel * 17) % 256,
    );
    const carrierPath = testInfo.outputPath('text-carrier.png');
    await fs.writeFile(carrierPath, carrier);

    const encryptPanel = page.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    await encryptPanel.locator('input[type="file"]').first().setInputFiles(carrierPath);
    await expect(page.getByTestId('carrier-capacity')).toContainText('可用容量');

    await page.getByTestId('hidden-type-select').getByText('隐藏文本', { exact: true }).click();
    const secret = '加密隐藏文本 secret-你好';
    await page.getByTestId('secret-text-input').fill(secret);
    await expect(page.getByTestId('capacity-precheck')).toContainText('隐藏内容需要');
    await expect(page.getByTestId('capacity-precheck')).not.toContainText('容量不足');

    await page.getByTestId('encryption-switch').click();
    await page.getByTestId('encrypt-password').fill('correct-password');
    await expect(page.getByTestId('capacity-precheck')).toContainText('含加密开销');

    const encryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('encrypt-stego-button').click();
    const encryptedDownload = await encryptDownloadPromise;
    const encryptedPath = testInfo.outputPath('encrypted-text-stego.png');
    await encryptedDownload.saveAs(encryptedPath);

    await page.getByRole('tab', { name: '图片反隐写' }).click();
    const decryptPanel = page.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    await decryptPanel.locator('input[type="file"]').first().setInputFiles(encryptedPath);
    await page.getByTestId('decrypt-stego-button').click();
    await expect(page.getByText('该图片隐藏内容已加密，请输入口令后再解析')).toBeVisible();

    await page.getByTestId('decrypt-password').fill('wrong-password');
    await page.getByTestId('decrypt-stego-button').click();
    await expect(page.getByText('解密失败：密码错误或密文已被篡改')).toBeVisible();

    await page.getByTestId('decrypt-password').fill('correct-password');
    await page.getByTestId('decrypt-stego-button').click();
    await expect(page.getByText('解析成功！')).toBeVisible();
    await expect(page.getByTestId('decrypted-text-output')).toHaveValue(secret);
  });

  test('可以隐藏任意文件并保存还原', async ({ page }, testInfo) => {
    await page.goto('/image_steganography');

    const carrier = createPng(256, 256, (x, y, channel) =>
      channel === 3 ? 255 : (x * 7 + y * 11 + channel * 19) % 256,
    );
    const carrierPath = testInfo.outputPath('file-carrier.png');
    const content = Buffer.from('arbitrary file payload 你好\n' + 'payload-'.repeat(40), 'utf8');
    const secretPath = testInfo.outputPath('secret-document.txt');
    await fs.writeFile(carrierPath, carrier);
    await fs.writeFile(secretPath, content);

    const encryptPanel = page.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    await encryptPanel.locator('input[type="file"]').first().setInputFiles(carrierPath);
    await expect(page.getByTestId('carrier-capacity')).toContainText('可用容量');

    await page.getByTestId('hidden-type-select').getByText('隐藏文件', { exact: true }).click();
    await page.locator('#secret-file-input').setInputFiles(secretPath);
    await expect(page.getByTestId('capacity-precheck')).not.toContainText('容量不足');

    const encryptDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('encrypt-stego-button').click();
    const encryptedDownload = await encryptDownloadPromise;
    const encryptedPath = testInfo.outputPath('file-stego.png');
    await encryptedDownload.saveAs(encryptedPath);

    await page.getByRole('tab', { name: '图片反隐写' }).click();
    const decryptPanel = page.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    await decryptPanel.locator('input[type="file"]').first().setInputFiles(encryptedPath);
    await page.getByTestId('decrypt-stego-button').click();
    await expect(page.getByText('解析成功！')).toBeVisible();
    await expect(page.getByTestId('decrypted-file-result')).toContainText('secret-document.txt');

    const saveDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('save-decrypted-button').click();
    const savedDownload = await saveDownloadPromise;
    const savedPath = testInfo.outputPath('restored-document.txt');
    await savedDownload.saveAs(savedPath);
    expect(await fs.readFile(savedPath)).toEqual(content);
  });

  test('容量不足时会在隐写前提示并禁用按钮', async ({ page }, testInfo) => {
    await page.goto('/image_steganography');

    const carrier = createPng(32, 32, (x, y, channel) =>
      channel === 3 ? 255 : (x + y + channel) % 256,
    );
    const carrierPath = testInfo.outputPath('small-carrier.png');
    await fs.writeFile(carrierPath, carrier);

    const encryptPanel = page.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    await encryptPanel.locator('input[type="file"]').first().setInputFiles(carrierPath);
    await expect(page.getByTestId('carrier-capacity')).toContainText('可用容量');

    await page.getByTestId('hidden-type-select').getByText('隐藏文本', { exact: true }).click();
    await page.getByTestId('secret-text-input').fill('x'.repeat(1000));

    await expect(page.getByTestId('capacity-precheck')).toContainText('容量不足');
    await expect(page.getByTestId('encrypt-stego-button')).toBeDisabled();
  });
});
