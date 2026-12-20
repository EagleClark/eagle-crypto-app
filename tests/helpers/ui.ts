import { screen } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

type User = ReturnType<typeof userEvent.setup>;

/** 在 Ant Design Select 中点击并选择一个选项。 */
export async function chooseAlgorithm(user: User, testId: string, optionLabel: string) {
  const container = screen.getByTestId(testId);
  const selector = container.querySelector('.ant-select') ?? container.querySelector('input');

  if (!selector) {
    throw new Error('未找到算法选择器');
  }

  await user.click(selector);

  const option = await screen.findByText(optionLabel);
  await user.click(option);
}
