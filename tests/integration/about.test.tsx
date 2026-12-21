import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntdApp, ConfigProvider } from 'antd';
import {
  AboutDialogProvider,
  useAboutDialog,
} from '@/app/components/AboutDialogProvider';

const eventMock = vi.hoisted(() => ({
  handler: null as null | ((event: { payload: string }) => void),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (_event: string, handler: (event: { payload: string }) => void) => {
    eventMock.handler = handler;
    return () => {};
  }),
}));

function Harness() {
  const { openAbout } = useAboutDialog();
  return (
    <button type="button" data-testid="open-about" onClick={() => openAbout('all')}>
      open
    </button>
  );
}

function renderAbout() {
  return render(
    <ConfigProvider>
      <AntdApp>
        <AboutDialogProvider>
          <Harness />
        </AboutDialogProvider>
      </AntdApp>
    </ConfigProvider>,
  );
}

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  eventMock.handler = null;
});

describe('关于弹窗', () => {
  it('点击后展示可复制的项目与作者链接', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderAbout();
    await user.click(screen.getByTestId('open-about'));

    expect(await screen.findByTestId('about-url-project')).toHaveValue(
      'https://github.com/EagleClark/eagle-crypto-app',
    );
    expect(screen.getByTestId('about-url-author')).toHaveValue('https://eagle90.com');
    expect(screen.getByTestId('about-disclaimer')).toHaveTextContent('非商业用途');
    expect(screen.getByTestId('about-disclaimer')).toHaveTextContent('个人开发者');

    await user.click(screen.getByTestId('about-copy-project'));
    expect(writeText).toHaveBeenCalledWith('https://github.com/EagleClark/eagle-crypto-app');
  });

  it('前端会监听 Tauri 菜单事件并打开对应弹窗', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });

    renderAbout();
    await waitFor(() => expect(eventMock.handler).not.toBeNull());

    await act(async () => {
      eventMock.handler!({ payload: 'author' });
    });

    expect(await screen.findByTestId('about-url-author')).toHaveValue('https://eagle90.com');
    expect(screen.queryByTestId('about-url-project')).not.toBeInTheDocument();
  });
});
