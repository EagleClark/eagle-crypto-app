import { expect, test } from '@playwright/test';

test.describe('滚动条样式', () => {
  test('下拉菜单、侧边栏与关于弹窗使用细滚动条', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 480 });
    await page.goto('/text_crypto');

    await page.getByTestId('text-algorithm-select').locator('.ant-select').click();
    const dropdownHolder = page.locator('.ant-select-dropdown-list-holder');
    await expect(dropdownHolder).toBeVisible();
    const dropdownStyle = await dropdownHolder.evaluate((element) => {
      const holderStyle = getComputedStyle(element);
      const scrollbarStyle = getComputedStyle(element, '::-webkit-scrollbar');
      return {
        scrollbarWidth: holderStyle.scrollbarWidth,
        width: scrollbarStyle.width,
      };
    });
    expect(dropdownStyle).toEqual({ scrollbarWidth: 'thin', width: '6px' });
    await page.keyboard.press('Escape');

    const nav = page.locator('.app-sidebar-nav');
    await expect(nav).toBeVisible();
    const navStyle = await nav.evaluate((element) => {
      const style = getComputedStyle(element);
      const scrollbarStyle = getComputedStyle(element, '::-webkit-scrollbar');
      return {
        scrollbarWidth: style.scrollbarWidth,
        width: scrollbarStyle.width,
        scrolls: element.scrollHeight > element.clientHeight,
      };
    });
    expect(navStyle.scrollbarWidth).toBe('thin');
    expect(navStyle.width).toBe('6px');
    expect(navStyle.scrolls).toBe(true);

    await page.goto('/file_crypto');
    await page.getByTestId('about-button').click();
    const aboutBody = page.locator('.about-modal .ant-modal-body');
    await expect(aboutBody).toBeVisible();
    const aboutStyle = await aboutBody.evaluate((element) => {
      const style = getComputedStyle(element);
      const scrollbarStyle = getComputedStyle(element, '::-webkit-scrollbar');
      return {
        scrollbarWidth: style.scrollbarWidth,
        width: scrollbarStyle.width,
        scrolls: element.scrollHeight > element.clientHeight,
      };
    });
    expect(aboutStyle.scrollbarWidth).toBe('thin');
    expect(aboutStyle.width).toBe('6px');
    expect(aboutStyle.scrolls).toBe(true);
  });
});
