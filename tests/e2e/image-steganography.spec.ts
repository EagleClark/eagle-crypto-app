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
    await page.goto('/image_steganography', { waitUntil: 'networkidle' });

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
});
