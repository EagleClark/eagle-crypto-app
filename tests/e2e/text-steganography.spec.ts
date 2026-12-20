import { expect, test } from '@playwright/test';
import { stripZeroWidth } from './helpers';

test.describe('文本隐写', () => {
  test('文本隐写与反隐写往返', async ({ page }) => {
    await page.goto('/text_steganography', { waitUntil: 'networkidle' });

    const carrier = '公开文本 Hello 世界 😀';
    const secret = '绝密内容 top secret 🔐\n第二行';

    await page.getByTestId('text-stego-carrier').fill(carrier);
    await page.getByTestId('text-stego-secret').fill(secret);
    await page.getByTestId('text-stego-embed').click();

    const generated = await page.getByTestId('text-stego-result').inputValue();
    expect(stripZeroWidth(generated)).toBe(carrier);
    expect(generated).not.toBe(carrier);

    await page.getByTestId('text-stego-input').fill(generated);
    await page.getByTestId('text-stego-extract').click();
    await expect(page.getByTestId('text-stego-hidden')).toHaveValue(secret);
  });

  test('敏感词绕过保留可见文本并插入零宽字符', async ({ page }) => {
    await page.goto('/text_steganography', { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: '敏感词绕过' }).click();

    const input = '敏感词测试 😀abc';
    await page.getByTestId('sensitive-words-input').fill(input);
    await page.getByTestId('sensitive-words-process').click();

    const result = await page.getByTestId('sensitive-words-result').inputValue();
    expect(stripZeroWidth(result)).toBe(input);
    expect(result.length).toBeGreaterThan(input.length);
  });
});
