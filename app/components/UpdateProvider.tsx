'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, Button, Modal, Progress, Space, Spin, Typography } from 'antd';
import { CheckCircleOutlined, CloudDownloadOutlined } from '@ant-design/icons';
import type { DownloadEvent, Update } from '@tauri-apps/plugin-updater';
import packageJson from '../../package.json';
import { isTauriRuntime } from '../lib/platform/fileIo';
import {
  formatUpdateBytes,
  formatUpdateReleaseDate,
  getUpdateDownloadPercent,
  getUpdateErrorMessage,
  type UpdateReleaseInfo,
} from '../lib/platform/update';

export const AUTO_UPDATE_CHECK_DELAY_MS = 3000;
const UPDATE_CHECK_TIMEOUT_MS = 20_000;

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'unsupported'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'restarting'
  | 'error';

type UpdateErrorKind = 'check' | 'install' | 'restart';

interface UpdateState {
  phase: UpdatePhase;
  release?: UpdateReleaseInfo;
  downloadedBytes: number;
  contentLength?: number;
  errorKind?: UpdateErrorKind;
  errorMessage?: string;
}

interface UpdateContextValue {
  phase: UpdatePhase;
  availableVersion: string | null;
  requestUpdateCheck: () => void;
}

const INITIAL_STATE: UpdateState = {
  phase: 'idle',
  downloadedBytes: 0,
};

const UpdateContext = createContext<UpdateContextValue>({
  phase: 'idle',
  availableVersion: null,
  requestUpdateCheck: () => {},
});

export function useUpdate() {
  return useContext(UpdateContext);
}

function getDialogTitle(state: UpdateState): string {
  switch (state.phase) {
    case 'available':
      return '发现新版本';
    case 'downloading':
    case 'installing':
    case 'restarting':
      return '正在更新';
    case 'error':
      return state.errorKind === 'check'
        ? '检查更新失败'
        : state.errorKind === 'restart'
          ? '重启失败'
          : '更新安装失败';
    case 'unsupported':
      return '自动更新';
    default:
      return '检查更新';
  }
}

function UpdateDialogBody({ state }: { state: UpdateState }) {
  const { phase, release } = state;

  if (phase === 'checking') {
    return (
      <div className="app-stack py-5 text-center" data-testid="update-checking">
        <Spin size="large" />
        <Typography.Text strong>正在检查更新…</Typography.Text>
        <Typography.Text type="secondary">正在连接更新服务，请稍候。</Typography.Text>
      </div>
    );
  }

  if (phase === 'unsupported') {
    return (
      <Alert
        data-testid="update-unsupported"
        type="info"
        showIcon
        title="自动更新仅支持桌面客户端"
        description="当前为浏览器预览版本，请安装桌面客户端后使用自动更新。"
      />
    );
  }

  if (phase === 'up-to-date') {
    return (
      <div className="app-stack py-5 text-center" data-testid="update-up-to-date">
        <CheckCircleOutlined aria-hidden style={{ color: '#52c41a', fontSize: 48 }} />
        <Typography.Title level={4} style={{ margin: 0 }}>
          当前已是最新版本
        </Typography.Title>
        <Typography.Text type="secondary">当前版本 v{packageJson.version}</Typography.Text>
      </div>
    );
  }

  if (phase === 'available' && release) {
    const releaseDate = formatUpdateReleaseDate(release.date);
    const notes = release.body?.trim() || '此版本未提供更新说明。';

    return (
      <div className="app-stack" data-testid="update-available">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Space wrap>
            <Typography.Text type="secondary">当前 v{release.currentVersion}</Typography.Text>
            <span aria-hidden>→</span>
            <Typography.Text strong>新版本 v{release.version}</Typography.Text>
          </Space>
          {releaseDate && (
            <Typography.Text type="secondary" data-testid="update-release-date">
              {releaseDate}
            </Typography.Text>
          )}
        </div>
        <div className="rounded-lg border border-solid border-gray-200 p-3">
          <Typography.Title level={5} style={{ marginTop: 0 }}>
            更新内容
          </Typography.Title>
          <div
            data-testid="update-release-notes"
            style={{
              maxHeight: 260,
              overflowY: 'auto',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {notes}
          </div>
        </div>
        <Typography.Text type="secondary">
          点击「立即更新」后将自动下载、校验并安装，完成后会重新启动应用。
        </Typography.Text>
      </div>
    );
  }

  if (phase === 'downloading' && release) {
    const percent = getUpdateDownloadPercent(state.downloadedBytes, state.contentLength);

    return (
      <div className="app-stack" data-testid="update-progress">
        <Progress percent={percent ?? 0} status="active" showInfo={false} />
        <div className="flex items-center justify-between gap-3">
          <Typography.Text strong data-testid="update-progress-percent">
            {percent === undefined ? '正在下载…' : `${percent}%`}
          </Typography.Text>
          <Typography.Text type="secondary" data-testid="update-progress-bytes">
            {state.contentLength
              ? `${formatUpdateBytes(state.downloadedBytes)} / ${formatUpdateBytes(state.contentLength)}`
              : state.downloadedBytes > 0
                ? `已下载 ${formatUpdateBytes(state.downloadedBytes)}`
                : '正在连接下载服务器…'}
          </Typography.Text>
        </div>
        <Typography.Text type="secondary">
          正在下载 v{release.version}，请保持网络连接。下载完成后会自动校验签名并安装。
        </Typography.Text>
      </div>
    );
  }

  if (phase === 'installing') {
    return (
      <div className="app-stack py-4 text-center" data-testid="update-installing">
        <Spin size="large" />
        <Typography.Text strong>下载完成，正在安装更新…</Typography.Text>
        <Typography.Text type="secondary">
          正在校验签名并准备新版本。应用即将退出，请不要手动关闭窗口。
        </Typography.Text>
      </div>
    );
  }

  if (phase === 'restarting') {
    return (
      <div className="app-stack py-4 text-center" data-testid="update-restarting">
        <Spin size="large" />
        <Typography.Text strong>更新已安装，正在重新启动…</Typography.Text>
        <Typography.Text type="secondary">新版本即将启动，请稍候。</Typography.Text>
      </div>
    );
  }

  if (phase === 'error') {
    const title = state.errorKind === 'check'
      ? '无法检查更新'
      : state.errorKind === 'restart'
        ? '更新已安装，但重启失败'
        : '更新安装失败';
    const guidance = state.errorKind === 'check'
      ? '请检查网络连接后重试。'
      : state.errorKind === 'restart'
        ? '请手动关闭并重新打开应用。'
        : '下载或安装更新时出错，请重试。';

    return (
      <Alert
        data-testid="update-error"
        type="error"
        showIcon
        title={title}
        description={
          <div>
            <div>{guidance}</div>
            <div style={{ marginTop: 4, wordBreak: 'break-word' }}>
              {state.errorMessage}
            </div>
          </div>
        }
      />
    );
  }

  return null;
}

export function UpdateProvider({
  children,
  autoCheckDelayMs = AUTO_UPDATE_CHECK_DELAY_MS,
}: {
  children: React.ReactNode;
  autoCheckDelayMs?: number;
}) {
  const [state, setState] = useState<UpdateState>(INITIAL_STATE);
  const [dialogOpen, setDialogOpen] = useState(false);
  const stateRef = useRef<UpdateState>(INITIAL_STATE);
  const updateRef = useRef<Update | null>(null);
  const mountedRef = useRef(false);
  const checkRequestedManuallyRef = useRef(false);

  const applyState = useCallback((nextState: UpdateState) => {
    stateRef.current = nextState;
    setState(nextState);
  }, []);

  const runCheck = useCallback(async (source: 'auto' | 'manual') => {
    const currentPhase = stateRef.current.phase;

    if (
      currentPhase === 'checking'
      || currentPhase === 'downloading'
      || currentPhase === 'installing'
      || currentPhase === 'restarting'
    ) {
      if (source === 'manual') {
        setDialogOpen(true);
      }
      return;
    }

    if (source === 'manual') {
      setDialogOpen(true);
    }

    checkRequestedManuallyRef.current = source === 'manual';

    const previousUpdate = updateRef.current;
    updateRef.current = null;
    if (previousUpdate) {
      void previousUpdate.close().catch(() => {});
    }

    applyState({ phase: 'checking', downloadedBytes: 0 });

    if (!isTauriRuntime()) {
      applyState({ phase: 'unsupported', downloadedBytes: 0 });
      return;
    }

    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const update = await check({ timeout: UPDATE_CHECK_TIMEOUT_MS });

      if (!mountedRef.current) {
        if (update) {
          void update.close().catch(() => {});
        }
        return;
      }

      if (!update) {
        applyState({ phase: 'up-to-date', downloadedBytes: 0 });
        return;
      }

      updateRef.current = update;
      applyState({
        phase: 'available',
        downloadedBytes: 0,
        release: {
          currentVersion: update.currentVersion,
          version: update.version,
          date: update.date,
          body: update.body,
        },
      });
      setDialogOpen(true);
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }

      if (source === 'auto' && !checkRequestedManuallyRef.current) {
        // 后台检查保持安静，不因临时断网打断用户；仍可手动重试。
        applyState({ phase: 'idle', downloadedBytes: 0 });
      } else {
        applyState({
          phase: 'error',
          downloadedBytes: 0,
          errorKind: 'check',
          errorMessage: getUpdateErrorMessage(error),
        });
      }
    }
  }, [applyState]);

  const requestUpdateCheck = useCallback(() => {
    const currentPhase = stateRef.current.phase;

    if (
      currentPhase === 'checking'
      || currentPhase === 'available'
      || currentPhase === 'downloading'
      || currentPhase === 'installing'
      || currentPhase === 'restarting'
    ) {
      if (currentPhase === 'checking') {
        checkRequestedManuallyRef.current = true;
      }
      setDialogOpen(true);
      return;
    }

    void runCheck('manual');
  }, [runCheck]);

  const restartApplication = useCallback(async () => {
    try {
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }

      applyState({
        ...stateRef.current,
        phase: 'error',
        errorKind: 'restart',
        errorMessage: getUpdateErrorMessage(error),
      });
    }
  }, [applyState]);

  const installUpdate = useCallback(async () => {
    if (stateRef.current.phase !== 'available') {
      return;
    }

    const update = updateRef.current;
    if (!update) {
      void runCheck('manual');
      return;
    }

    let downloadedBytes = 0;
    let contentLength: number | undefined;

    applyState({
      ...stateRef.current,
      phase: 'downloading',
      downloadedBytes: 0,
      contentLength: undefined,
      errorKind: undefined,
      errorMessage: undefined,
    });

    try {
      await update.downloadAndInstall((event: DownloadEvent) => {
        if (!mountedRef.current) {
          return;
        }

        if (event.event === 'Started') {
          contentLength = event.data.contentLength;
          applyState({
            ...stateRef.current,
            phase: 'downloading',
            downloadedBytes,
            contentLength,
          });
        } else if (event.event === 'Progress') {
          downloadedBytes += event.data.chunkLength;
          applyState({
            ...stateRef.current,
            phase: 'downloading',
            downloadedBytes,
            contentLength,
          });
        } else {
          applyState({
            ...stateRef.current,
            phase: 'installing',
            downloadedBytes,
            contentLength,
          });
        }
      });

      if (!mountedRef.current) {
        return;
      }

      updateRef.current = null;
      applyState({
        ...stateRef.current,
        phase: 'restarting',
        errorKind: undefined,
        errorMessage: undefined,
      });
      await restartApplication();
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }

      const failedUpdate = updateRef.current;
      updateRef.current = null;
      if (failedUpdate) {
        void failedUpdate.close().catch(() => {});
      }

      applyState({
        ...stateRef.current,
        phase: 'error',
        errorKind: 'install',
        errorMessage: getUpdateErrorMessage(error),
      });
    }
  }, [applyState, restartApplication, runCheck]);

  const retry = useCallback(() => {
    if (stateRef.current.phase === 'error' && stateRef.current.errorKind === 'restart') {
      void restartApplication();
      return;
    }

    void runCheck('manual');
  }, [restartApplication, runCheck]);

  const closeDialog = useCallback(() => {
    const phase = stateRef.current.phase;
    if (phase === 'downloading' || phase === 'installing' || phase === 'restarting') {
      return;
    }

    setDialogOpen(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      const update = updateRef.current;
      updateRef.current = null;
      if (update) {
        void update.close().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }

    const timer = window.setTimeout(() => {
      void runCheck('auto');
    }, Math.max(0, autoCheckDelayMs));

    return () => window.clearTimeout(timer);
  }, [autoCheckDelayMs, runCheck]);

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }

    let disposed = false;
    let unlisten: (() => void) | undefined;

    const register = async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const stop = await listen('update-check-requested', () => {
          requestUpdateCheck();
        });

        if (disposed) {
          stop();
        } else {
          unlisten = stop;
        }
      } catch {
        // 某些浏览器环境没有原生菜单事件监听，手动入口仍可使用。
      }
    };

    void register();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [requestUpdateCheck]);

  const availableVersion = state.phase === 'available' && state.release
    ? state.release.version
    : null;
  const contextValue = useMemo<UpdateContextValue>(() => ({
    phase: state.phase,
    availableVersion,
    requestUpdateCheck,
  }), [availableVersion, requestUpdateCheck, state.phase]);

  const isBusy = state.phase === 'downloading'
    || state.phase === 'installing'
    || state.phase === 'restarting';
  const modalOpen = dialogOpen && state.phase !== 'idle';

  let footer: React.ReactNode = null;
  if (state.phase === 'checking' || state.phase === 'unsupported') {
    footer = <Button onClick={closeDialog}>关闭</Button>;
  } else if (state.phase === 'available') {
    footer = (
      <Space>
        <Button onClick={closeDialog}>稍后</Button>
        <Button
          type="primary"
          icon={<CloudDownloadOutlined />}
          onClick={() => void installUpdate()}
        >
          立即更新
        </Button>
      </Space>
    );
  } else if (state.phase === 'up-to-date') {
    footer = (
      <Space>
        <Button onClick={closeDialog}>关闭</Button>
        <Button type="primary" onClick={() => void runCheck('manual')}>
          重新检查
        </Button>
      </Space>
    );
  } else if (state.phase === 'error') {
    footer = (
      <Space>
        <Button onClick={closeDialog}>关闭</Button>
        <Button type="primary" onClick={retry}>
          {state.errorKind === 'restart' ? '重新启动' : '重试'}
        </Button>
      </Space>
    );
  }

  return (
    <UpdateContext.Provider value={contextValue}>
      {children}
      <Modal
        open={modalOpen}
        className="update-modal"
        title={getDialogTitle(state)}
        width={560}
        footer={footer}
        closable={!isBusy}
        mask={{ closable: !isBusy }}
        keyboard={!isBusy}
        onCancel={closeDialog}
        destroyOnHidden
      >
        <div data-testid="update-dialog">
          <UpdateDialogBody state={state} />
        </div>
      </Modal>
    </UpdateContext.Provider>
  );
}
