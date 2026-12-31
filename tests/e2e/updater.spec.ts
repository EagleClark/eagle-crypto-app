import { expect, test } from '@playwright/test';

test.describe('自动更新入口', () => {
  test('浏览器预览点击检查更新会说明仅桌面客户端可用', async ({ page }) => {
    await page.goto('/file_crypto');

    const updateButton = page.getByTestId('update-button');
    await expect(updateButton).toContainText('检查更新');
    await updateButton.click();

    await expect(page.getByRole('dialog', { name: '自动更新' })).toBeVisible();
    await expect(page.getByTestId('update-unsupported')).toContainText(
      '自动更新仅支持桌面客户端',
    );

    await page.getByRole('button', { name: /关\s*闭/ }).click();
    await expect(page.getByTestId('update-unsupported')).toBeHidden();
  });
});
