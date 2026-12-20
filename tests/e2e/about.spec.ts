import { expect, test } from '@playwright/test';

test.describe('关于弹窗', () => {
  test('展示项目与作者链接，并可复制到剪贴板', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/file_crypto', { waitUntil: 'networkidle' });

    await page.getByTestId('about-button').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByTestId('about-url-project')).toHaveValue(
      'https://github.com/EagleClark/eagle-crypto-app',
    );
    await expect(page.getByTestId('about-url-author')).toHaveValue('https://eagle90.com');

    await page.getByTestId('about-copy-project').click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe('https://github.com/EagleClark/eagle-crypto-app');
  });
});
