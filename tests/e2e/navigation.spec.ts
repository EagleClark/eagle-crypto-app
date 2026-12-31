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

    await page.getByRole('link', { name: '文本加密/解密' }).click();
    await expect(page).toHaveURL(/\/text_crypto$/);
    await expect(page.getByTestId('text-algorithm-select')).toBeVisible();

    await page.getByRole('link', { name: '数字签名' }).click();
    await expect(page).toHaveURL(/\/signature$/);
    await expect(page.getByTestId('signature-algorithm-select')).toBeVisible();

    await page.getByRole('link', { name: /编码/ }).click();
    await expect(page).toHaveURL(/\/encoding$/);
    await expect(page.getByTestId('encoding-select')).toBeVisible();

    await page.getByRole('link', { name: '摘要 / 哈希' }).click();
    await expect(page).toHaveURL(/\/hash$/);
    await expect(page.getByTestId('hash-select')).toBeVisible();

    await page.getByRole('link', { name: '文本隐写' }).click();
    await expect(page).toHaveURL(/\/text_steganography$/);
    await expect(page.getByTestId('text-stego-carrier')).toBeVisible();

    await page.getByRole('link', { name: '图片隐写' }).click();
    await expect(page).toHaveURL(/\/image_steganography$/);
    await expect(page.getByRole('tab', { name: '图片隐写' })).toBeVisible();

    await page.getByRole('link', { name: '文件加密/解密' }).click();
    await expect(page).toHaveURL(/\/file_crypto$/);
  });

  test('大屏幕下充分利用内容宽度且页面无横向溢出', async ({ page }) => {
    await page.setViewportSize({ width: 1680, height: 1000 });
    await page.goto('/text_crypto');

    await expect(page.getByText('加解密', { exact: true })).toBeVisible();

    const layout = await page.evaluate(() => {
      const main = document.querySelector('main.ant-layout-content');
      const wrapper = main?.firstElementChild as HTMLElement | null;

      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        wrapperWidth: wrapper?.getBoundingClientRect().width ?? 0,
      };
    });

    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth);
    expect(layout.wrapperWidth).toBeGreaterThan(1000);

    await page.setViewportSize({ width: 800, height: 600 });
    await expect(page.locator('.ant-layout-sider-collapsed')).toBeVisible();
    await expect(page.locator('.app-sidebar-brand-title')).toBeHidden();
  });

  test('默认桌面窗口下侧边栏展开且全部导航直接可见', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/file_crypto');

    await expect(page.locator('.ant-layout-sider-collapsed')).toHaveCount(0);
    const navigationSize = await page.locator('.app-sidebar-nav').evaluate((element) => ({
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
    }));

    expect(navigationSize.scrollHeight).toBeLessThanOrEqual(navigationSize.clientHeight);
    await expect(page.getByTestId('update-button')).toBeVisible();
    await expect(page.getByTestId('about-button')).toBeVisible();
    await expect(page.getByTestId('theme-toggle')).toBeVisible();
  });
});
