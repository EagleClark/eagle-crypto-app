import type { Locator, Page } from '@playwright/test';

const ZERO_WIDTH_PATTERN = /[\u200B-\u200F\uFEFF]/g;

export function stripZeroWidth(text: string): string {
  return text.replace(ZERO_WIDTH_PATTERN, '');
}

/** 打开 Ant Design Select 并选择指定选项。 */
export async function selectAlgorithm(page: Page, testId: string, optionLabel: string) {
  const container = page.getByTestId(testId);
  const select = container.locator('.ant-select');
  await select.click();

  const option: Locator = page
    .locator('.ant-select-item-option')
    .filter({ hasText: optionLabel })
    .first();
  await option.click();
}
