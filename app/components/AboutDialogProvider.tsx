'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { App, Button, Input, Modal, Space, Typography } from 'antd';
import { CopyOutlined, ExportOutlined, InfoCircleOutlined } from '@ant-design/icons';
import packageJson from '../../package.json';
import { copyToClipboard } from '../lib/platform/clipboard';
import { isTauriRuntime } from '../lib/platform/fileIo';

type AboutTarget = 'project' | 'author' | 'all';

interface AboutLink {
  key: 'project' | 'author';
  title: string;
  description: string;
  url: string;
}

const ABOUT_LINKS: Record<'project' | 'author', AboutLink> = {
  project: {
    key: 'project',
    title: '项目主页',
    description: 'eagle-crypto-app 的源代码、更新记录与问题反馈',
    url: 'https://github.com/EagleClark/eagle-crypto-app',
  },
  author: {
    key: 'author',
    title: '作者博客',
    description: 'Eagle Clark 的个人博客',
    url: 'https://eagle90.com',
  },
};

interface AboutDialogContextValue {
  openAbout: (target?: AboutTarget) => void;
}

const AboutDialogContext = createContext<AboutDialogContextValue>({
  openAbout: () => {},
});

export function useAboutDialog() {
  return useContext(AboutDialogContext);
}

export function AboutDialogProvider({ children }: { children: React.ReactNode }) {
  const [target, setTarget] = useState<AboutTarget | null>(null);
  const { message } = App.useApp();

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }

    let unlisten: (() => void) | undefined;
    let disposed = false;

    const register = async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const stop = await listen<string>('about-dialog', (event) => {
          if (event.payload === 'project' || event.payload === 'author') {
            setTarget(event.payload);
          } else {
            setTarget('all');
          }
        });

        if (disposed) {
          stop();
        } else {
          unlisten = stop;
        }
      } catch {
        // 浏览器模式没有原生菜单事件，忽略即可。
      }
    };

    void register();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const openAbout = useCallback((nextTarget: AboutTarget = 'all') => {
    setTarget(nextTarget);
  }, []);

  const links = useMemo(() => {
    if (target === 'project') {
      return [ABOUT_LINKS.project];
    }

    if (target === 'author') {
      return [ABOUT_LINKS.author];
    }

    if (target === 'all') {
      return [ABOUT_LINKS.project, ABOUT_LINKS.author];
    }

    return [];
  }, [target]);

  const handleCopy = async (url: string) => {
    try {
      await copyToClipboard(url);
      message.success('链接已复制到剪贴板');
    } catch {
      message.error('复制失败，请手动选中复制');
    }
  };

  const handleOpen = async (url: string) => {
    try {
      if (isTauriRuntime()) {
        const { openUrl } = await import('@tauri-apps/plugin-opener');
        await openUrl(url);
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch {
      message.error('无法打开链接，请手动复制后在浏览器中访问');
    }
  };

  const title = target === 'project'
    ? '关于项目'
    : target === 'author'
      ? '关于作者'
      : '关于 eagle-crypto-app';

  return (
    <AboutDialogContext.Provider value={useMemo(() => ({ openAbout }), [openAbout])}>
      {children}
      <Modal
        open={target !== null}
        className="about-modal"
        title={
          <Space>
            <InfoCircleOutlined />
            <span>{title}</span>
          </Space>
        }
        footer={null}
        width={620}
        styles={{ body: { maxHeight: 'calc(100vh - 220px)', overflowY: 'auto' } }}
        onCancel={() => setTarget(null)}
        destroyOnHidden
      >
        <div className="app-stack" data-testid="about-dialog">
          {links.map((link) => (
            <div key={link.key} className="rounded-lg border border-solid border-gray-200 p-3">
              <Typography.Title level={5} style={{ marginTop: 0 }}>
                {link.title}
              </Typography.Title>
              <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
                {link.description}
              </Typography.Paragraph>
              <Input
                readOnly
                value={link.url}
                data-testid={`about-url-${link.key}`}
                onFocus={(event) => event.currentTarget.select()}
                onClick={(event) => event.currentTarget.select()}
              />
              <Space style={{ marginTop: 8 }}>
                <Button
                  icon={<CopyOutlined />}
                  data-testid={`about-copy-${link.key}`}
                  onClick={() => void handleCopy(link.url)}
                >
                  复制链接
                </Button>
                <Button
                  type="primary"
                  icon={<ExportOutlined />}
                  data-testid={`about-open-${link.key}`}
                  onClick={() => void handleOpen(link.url)}
                >
                  打开链接
                </Button>
              </Space>
            </div>
          ))}

          <div
            className="rounded-lg border border-solid border-gray-200 p-3"
            data-testid="about-disclaimer"
          >
            <Typography.Title level={5} style={{ marginTop: 0 }}>
              免责声明
            </Typography.Title>
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
              本项目由个人开发者出于兴趣与学习目的开发和维护，仅用于学习、研究、技术交流和非商业用途，
              未经作者许可请勿用于商业用途。软件按“现状”提供，不附带任何明示或暗示的担保；
              因使用或无法使用本软件产生的任何直接或间接后果，均由使用者自行承担，作者不承担责任。
              请遵守当地法律法规，勿将本工具用于违法、侵权或未经授权的用途，也请不要使用标记为“不安全”的算法保护真实敏感数据。
            </Typography.Paragraph>
          </div>

          <div className="text-sm opacity-70">
            eagle-crypto-app v{packageJson.version} · 作者 Eagle Clark · MIT License
          </div>
        </div>
      </Modal>
    </AboutDialogContext.Provider>
  );
}
