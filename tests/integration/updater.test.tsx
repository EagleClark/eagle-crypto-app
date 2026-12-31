import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntdApp, ConfigProvider } from 'antd';
import type { DownloadEvent } from '@tauri-apps/plugin-updater';
import { UpdateProvider, useUpdate } from '@/app/components/UpdateProvider';

const updaterMock = vi.hoisted(() => ({
  check: vi.fn(),
  relaunch: vi.fn(),
  listen: vi.fn(),
  unlisten: vi.fn(),
  menuHandler: null as null | (() => void),
}));

vi.mock('@tauri-apps/plugin-updater', () => ({
  check: updaterMock.check,
}));

vi.mock('@tauri-apps/plugin-process', () => ({
  relaunch: updaterMock.relaunch,
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: updaterMock.listen,
}));

function createMockUpdate() {
  return {
    currentVersion: '0.16.0',
    version: '0.17.0',
    date: '2027-01-15T08:00:00Z',
    body: '新增自动更新功能\n修复若干问题',
    downloadAndInstall: vi.fn<
      (onEvent?: (event: DownloadEvent) => void) => Promise<void>
    >(async () => {}),
    close: vi.fn(async () => {}),
  };
}

function UpdateHarness() {
  const { phase, availableVersion, requestUpdateCheck } = useUpdate();

  return (
    <div>
      <button type="button" data-testid="manual-update-check" onClick={requestUpdateCheck}>
        检查更新
      </button>
      <span data-testid="update-phase">{phase}</span>
      <span data-testid="available-version">{availableVersion ?? ''}</span>
    </div>
  );
}

function renderUpdater(autoCheckDelayMs = 60_000) {
  return render(
    <ConfigProvider theme={{ token: { motion: false } }}>
      <AntdApp>
        <UpdateProvider autoCheckDelayMs={autoCheckDelayMs}>
          <UpdateHarness />
        </UpdateProvider>
      </AntdApp>
    </ConfigProvider>,
  );
}

beforeEach(() => {
  Object.defineProperty(window, '__TAURI_INTERNALS__', {
    configurable: true,
    value: {},
  });
  updaterMock.check.mockReset();
  updaterMock.check.mockResolvedValue(null);
  updaterMock.relaunch.mockReset();
  updaterMock.relaunch.mockResolvedValue(undefined);
  updaterMock.listen.mockReset();
  updaterMock.listen.mockImplementation(
    async (eventName: string, handler: () => void) => {
      if (eventName === 'update-check-requested') {
        updaterMock.menuHandler = handler;
      }
      return updaterMock.unlisten;
    },
  );
  updaterMock.unlisten.mockReset();
  updaterMock.menuHandler = null;
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe('自动更新', () => {
  it('启动后自动检查更新，发现新版本时展示版本与更新说明', async () => {
    updaterMock.check.mockResolvedValue(createMockUpdate());

    renderUpdater(0);

    expect(await screen.findByTestId('update-available')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '发现新版本' })).toBeInTheDocument();
    expect(screen.getByTestId('update-release-notes')).toHaveTextContent('新增自动更新功能');
    expect(screen.getByTestId('available-version')).toHaveTextContent('0.17.0');
    expect(updaterMock.check).toHaveBeenCalledTimes(1);
  });

  it('后台检查没有更新时保持安静，手动检查会重新请求并展示结果', async () => {
    const user = userEvent.setup();
    renderUpdater(0);

    await waitFor(() => expect(updaterMock.check).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('update-phase')).toHaveTextContent('up-to-date'),
    );
    expect(screen.queryByTestId('update-dialog')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('manual-update-check'));

    expect(await screen.findByTestId('update-up-to-date')).toHaveTextContent(
      '当前已是最新版本',
    );
    expect(updaterMock.check).toHaveBeenCalledTimes(2);
  });

  it('下载时显示真实进度，安装后重新启动应用', async () => {
    let finishDownload: (() => void) | undefined;
    let downloadEvents: ((event: DownloadEvent) => void) | undefined;
    const update = createMockUpdate();
    update.downloadAndInstall.mockImplementation(
      async (onEvent?: (event: DownloadEvent) => void) => {
        if (!onEvent) {
          return;
        }
        downloadEvents = onEvent;
        onEvent({ event: 'Started', data: { contentLength: 1024 * 1024 } });
        onEvent({ event: 'Progress', data: { chunkLength: 512 * 1024 } });
        await new Promise<void>((resolve) => {
          finishDownload = resolve;
        });
        onEvent({ event: 'Progress', data: { chunkLength: 512 * 1024 } });
        onEvent({ event: 'Finished' });
      },
    );
    updaterMock.check.mockResolvedValue(update);
    const user = userEvent.setup();
    renderUpdater();

    await user.click(screen.getByTestId('manual-update-check'));
    expect(await screen.findByTestId('update-available')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /立即更新/ }));

    expect(await screen.findByTestId('update-progress')).toBeInTheDocument();
    expect(screen.getByTestId('update-progress-percent')).toHaveTextContent('50%');
    expect(screen.getByTestId('update-progress-bytes')).toHaveTextContent(
      '512.0 KB / 1.0 MB',
    );

    expect(finishDownload).toBeDefined();
    expect(downloadEvents).toBeDefined();
    await act(async () => {
      downloadEvents?.({ event: 'Finished' });
      finishDownload?.();
      await Promise.resolve();
    });

    expect(await screen.findByTestId('update-restarting')).toHaveTextContent(
      '正在重新启动',
    );
    await waitFor(() => expect(updaterMock.relaunch).toHaveBeenCalledTimes(1));
  });

  it('检查失败时展示错误，重试成功后展示可用更新', async () => {
    updaterMock.check
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce(createMockUpdate());
    const user = userEvent.setup();
    renderUpdater();

    await user.click(screen.getByTestId('manual-update-check'));
    expect(await screen.findByTestId('update-error')).toHaveTextContent('network unavailable');
    expect(screen.getByRole('dialog', { name: '检查更新失败' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /重\s*试/ }));

    expect(await screen.findByTestId('update-available')).toBeInTheDocument();
    expect(updaterMock.check).toHaveBeenCalledTimes(2);
  });

  it('后台检查失败时不弹出错误窗口，也不打断当前页面', async () => {
    updaterMock.check.mockRejectedValue(new Error('offline'));
    renderUpdater(0);

    await waitFor(() => expect(updaterMock.check).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('update-phase')).toHaveTextContent('idle'),
    );
    expect(screen.queryByTestId('update-dialog')).not.toBeInTheDocument();
  });

  it('后台检查进行中手动点击入口时，失败结果会显示在当前弹窗中', async () => {
    let rejectCheck: ((reason?: unknown) => void) | undefined;
    updaterMock.check.mockImplementation(
      () => new Promise((_, reject) => {
        rejectCheck = reject;
      }),
    );
    const user = userEvent.setup();
    renderUpdater(0);

    await waitFor(() => expect(updaterMock.check).toHaveBeenCalledTimes(1));
    await user.click(screen.getByTestId('manual-update-check'));
    expect(await screen.findByTestId('update-checking')).toBeInTheDocument();

    await act(async () => {
      rejectCheck?.(new Error('offline'));
      await Promise.resolve();
    });

    expect(await screen.findByTestId('update-error')).toHaveTextContent('offline');
    expect(updaterMock.check).toHaveBeenCalledTimes(1);
  });

  it('选择稍后关闭弹窗后，可从入口直接打开已有更新而不重复请求', async () => {
    updaterMock.check.mockResolvedValue(createMockUpdate());
    const user = userEvent.setup();
    renderUpdater();

    await user.click(screen.getByTestId('manual-update-check'));
    expect(await screen.findByTestId('update-available')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /稍\s*后/ }));

    await waitFor(() =>
      expect(screen.queryByTestId('update-available')).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('available-version')).toHaveTextContent('0.17.0');

    await user.click(screen.getByTestId('manual-update-check'));
    expect(await screen.findByTestId('update-available')).toBeInTheDocument();
    expect(updaterMock.check).toHaveBeenCalledTimes(1);
  });

  it('原生菜单的检查更新事件会触发同一更新流程', async () => {
    updaterMock.check.mockResolvedValue(createMockUpdate());
    renderUpdater();

    await waitFor(() => expect(updaterMock.menuHandler).not.toBeNull());
    await act(async () => {
      updaterMock.menuHandler?.();
    });

    expect(await screen.findByTestId('update-available')).toBeInTheDocument();
    expect(updaterMock.check).toHaveBeenCalledTimes(1);
  });

  it('浏览器预览不会请求桌面更新服务', async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    const user = userEvent.setup();
    renderUpdater(0);

    await user.click(screen.getByTestId('manual-update-check'));

    expect(await screen.findByTestId('update-unsupported')).toHaveTextContent(
      '自动更新仅支持桌面客户端',
    );
    expect(updaterMock.check).not.toHaveBeenCalled();
    expect(updaterMock.listen).not.toHaveBeenCalled();
  });
});
