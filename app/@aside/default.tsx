'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Badge } from 'antd';
import {
  AuditOutlined,
  BarcodeOutlined,
  CloudDownloadOutlined,
  FileProtectOutlined,
  FileTextOutlined,
  HighlightOutlined,
  InfoCircleOutlined,
  MoonOutlined,
  PictureOutlined,
  SignatureOutlined,
  SunOutlined,
  SwapOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { usePathname } from 'next/navigation';
import { ROUTER_MAP } from '../lib/constant';
import { useTheme } from '../lib/store/theme';
import { useAboutDialog } from '../components/AboutDialogProvider';
import { useUpdate } from '../components/UpdateProvider';

interface NavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
}

interface NavSection {
  key: string;
  title: string;
  items: NavItem[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    key: 'crypto',
    title: '加解密',
    items: [
      {
        href: ROUTER_MAP['/file_crypto'].path,
        label: ROUTER_MAP['/file_crypto'].title,
        icon: <FileProtectOutlined />,
      },
      {
        href: ROUTER_MAP['/text_crypto'].path,
        label: ROUTER_MAP['/text_crypto'].title,
        icon: <FileTextOutlined />,
      },
    ],
  },
  {
    key: 'key-exchange',
    title: '密钥协商',
    items: [
      {
        href: ROUTER_MAP['/key_exchange'].path,
        label: ROUTER_MAP['/key_exchange'].title,
        icon: <SwapOutlined />,
      },
    ],
  },
  {
    key: 'signature',
    title: '签名',
    items: [
      {
        href: ROUTER_MAP['/signature'].path,
        label: ROUTER_MAP['/signature'].title,
        icon: <SignatureOutlined />,
      },
    ],
  },
  {
    key: 'encoding',
    title: '编码',
    items: [
      {
        href: ROUTER_MAP['/encoding'].path,
        label: ROUTER_MAP['/encoding'].title,
        icon: <BarcodeOutlined />,
      },
    ],
  },
  {
    key: 'hash',
    title: '摘要',
    items: [
      {
        href: ROUTER_MAP['/hash'].path,
        label: ROUTER_MAP['/hash'].title,
        icon: <AuditOutlined />,
      },
    ],
  },
  {
    key: 'steganography',
    title: '隐写',
    items: [
      {
        href: ROUTER_MAP['/text_steganography'].path,
        label: ROUTER_MAP['/text_steganography'].title,
        icon: <HighlightOutlined />,
      },
      {
        href: ROUTER_MAP['/image_steganography'].path,
        label: ROUTER_MAP['/image_steganography'].title,
        icon: <PictureOutlined />,
      },
    ],
  },
];

export default function Aside() {
  const pathname = usePathname();
  const { switchTheme, theme } = useTheme();
  const { openAbout } = useAboutDialog();
  const { phase: updatePhase, availableVersion, requestUpdateCheck } = useUpdate();
  const updateChecking = updatePhase === 'checking';
  const updateAvailable = availableVersion !== null;

  return (
    <div className={`app-sidebar ${theme}`}>
      <div className="app-sidebar-brand">
        <div className="app-sidebar-brand-icon">
          <Image src="/app-icon.png" alt="Eagle Crypto" width={36} height={36} priority />
        </div>
        <div className="app-sidebar-brand-text">
          <div className="app-sidebar-brand-title">Eagle Crypto</div>
          <div className="app-sidebar-brand-subtitle">本地密码工具箱</div>
        </div>
      </div>

      <nav className="app-sidebar-nav" aria-label="主导航">
        {NAV_SECTIONS.map((section) => (
          <div className="app-sidebar-section" key={section.key}>
            <div className="app-sidebar-section-title">{section.title}</div>
            {section.items.map((item) => {
              const active = pathname === item.href;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  title={item.label}
                  data-testid={`nav-${item.href}`}
                  aria-current={active ? 'page' : undefined}
                  className={`app-sidebar-item${active ? ' is-active' : ''}`}
                >
                  <span className="app-sidebar-icon">{item.icon}</span>
                  <span className="app-sidebar-label">{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="app-sidebar-footer">
        <button
          type="button"
          className="app-sidebar-footer-item"
          title={updateAvailable
            ? `发现新版本 v${availableVersion}，点击查看`
            : updateChecking
              ? '正在检查更新'
              : '检查更新'}
          data-testid="update-button"
          onClick={requestUpdateCheck}
        >
          <Badge dot={updateAvailable} size="small">
            {updateChecking ? <SyncOutlined spin /> : <CloudDownloadOutlined />}
          </Badge>
          <span className="app-sidebar-label">
            {updateAvailable ? '发现新版本' : updateChecking ? '正在检查…' : '检查更新'}
          </span>
        </button>
        <button
          type="button"
          className="app-sidebar-footer-item"
          title="关于本应用"
          data-testid="about-button"
          onClick={() => openAbout('all')}
        >
          <InfoCircleOutlined />
          <span className="app-sidebar-label">关于</span>
        </button>
        <button
          type="button"
          className="app-sidebar-footer-item"
          title={theme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
          data-testid="theme-toggle"
          onClick={switchTheme}
        >
          {theme === 'dark' ? <SunOutlined /> : <MoonOutlined />}
          <span className="app-sidebar-label">
            {theme === 'dark' ? '浅色主题' : '深色主题'}
          </span>
        </button>
      </div>
    </div>
  );
}
