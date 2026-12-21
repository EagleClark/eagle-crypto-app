import { expect, test } from '@playwright/test';

test.describe('摘要 / 哈希', () => {
  test('独立页面支持 MD5 / SHA-1 / SHA-256 / SM3 且不显示安全标记', async ({ page }) => {
    await page.goto('/hash');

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
