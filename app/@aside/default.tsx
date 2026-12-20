'use client';

import React from 'react';
import { Button, Menu } from 'antd';
import {
  CodeOutlined,
  FileImageOutlined,
  FileTextOutlined,
  FormOutlined,
  InfoCircleOutlined,
  LockOutlined,
  MoonOutlined,
  SunOutlined,
} from '@ant-design/icons';
import type { MenuProps } from 'antd';
import { usePathname, useRouter } from 'next/navigation';
import { ROUTER_MAP } from '../lib/constant';
import { useTheme } from '../lib/store/theme';
import { useAboutDialog } from '../components/AboutDialogProvider';

export default function Aside() {
  const router = useRouter();
  const pathname = usePathname();
  const { switchTheme, theme } = useTheme();
  const { openAbout } = useAboutDialog();

  const items: MenuProps['items'] = [
    {
      type: 'group',
      key: 'group-crypto',
      label: '加解密',
      children: [
        {
          key: ROUTER_MAP['/file_crypto'].path,
          icon: <LockOutlined />,
          label: ROUTER_MAP['/file_crypto'].title,
        },
        {
          key: ROUTER_MAP['/text_crypto'].path,
          icon: <FileTextOutlined />,
          label: ROUTER_MAP['/text_crypto'].title,
        },
      ],
    },
    {
      type: 'group',
      key: 'group-signature',
      label: '签名',
      children: [
        {
          key: ROUTER_MAP['/signature'].path,
          icon: <FormOutlined />,
          label: ROUTER_MAP['/signature'].title,
        },
      ],
    },
    {
      type: 'group',
      key: 'group-encoding',
      label: '编码',
      children: [
        {
          key: ROUTER_MAP['/encoding'].path,
          icon: <CodeOutlined />,
          label: ROUTER_MAP['/encoding'].title,
        },
      ],
    },
    {
      type: 'group',
      key: 'group-steganography',
      label: '隐写',
      children: [
        {
          key: ROUTER_MAP['/text_steganography'].path,
          icon: <FileTextOutlined />,
          label: ROUTER_MAP['/text_steganography'].title,
        },
        {
          key: ROUTER_MAP['/image_steganography'].path,
          icon: <FileImageOutlined />,
          label: ROUTER_MAP['/image_steganography'].title,
        },
      ],
    },
  ];

  const selectedKey = pathname && pathname in ROUTER_MAP
    ? pathname
    : ROUTER_MAP['/file_crypto'].path;

  return (
    <div className="h-full flex flex-col justify-between">
      <Menu
        selectedKeys={[selectedKey]}
        inlineIndent={24}
        mode="inline"
        items={items}
        onClick={({ key }) => router.push(key)}
      />
      <div className="flex flex-col items-center gap-2 mb-4">
        <Button
          type="text"
          shape="circle"
          size="large"
          title="关于本应用"
          aria-label="关于本应用"
          data-testid="about-button"
          icon={<InfoCircleOutlined />}
          onClick={() => openAbout('all')}
        />
        <Button
          type="text"
          shape="circle"
          size="large"
          title="切换主题"
          aria-label="切换主题"
          data-testid="theme-toggle"
          icon={theme === 'dark' ? <SunOutlined /> : <MoonOutlined />}
          onClick={switchTheme}
        />
      </div>
    </div>
  );
}
