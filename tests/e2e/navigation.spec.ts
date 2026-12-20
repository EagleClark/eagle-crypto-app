import { expect, test } from '@playwright/test';

test.describe('导航与主题', () => {
  test('首页跳转到文件加解密，菜单导航可切换页面，主题可持久化', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/file_crypto$/);
    await expect(page.getByTestId('file-algorithm-select')).toBeVisible();

    const content = page.locator('main.ant-layout-content');
    await expect(content).toHaveClass(/dark/);

    await page.getByTestId('theme-toggle').click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('theme'))).toBe('light');
    await expect(content).toHaveClass(/light/);

    await page.reload();
    await expect(content).toHaveClass(/light/);
    await expect(page.getByTestId('file-algorithm-select')).toBeVisible();

    await page.getByRole('menuitem', { name: '文本加解密' }).click();
    await expect(page).toHaveURL(/\/text_crypto$/);
    await expect(page.getByTestId('text-algorithm-select')).toBeVisible();

    await page.getByRole('menuitem', { name: '文本隐写' }).click();
    await expect(page).toHaveURL(/\/text_steganography$/);
    await expect(page.getByTestId('text-stego-carrier')).toBeVisible();

    await page.getByRole('menuitem', { name: '图片隐写' }).click();
    await expect(page).toHaveURL(/\/image_steganography$/);
    await expect(page.getByRole('tab', { name: '图片隐写' })).toBeVisible();

    await page.getByRole('menuitem', { name: '文件加密/解密' }).click();
    await expect(page).toHaveURL(/\/file_crypto$/);
  });
});
