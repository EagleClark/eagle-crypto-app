'use client';

import React from 'react';
import { Button, Menu } from 'antd';
import {
  FileImageOutlined,
  FileTextOutlined,
  LockOutlined,
  MoonOutlined,
  SafetyCertificateOutlined,
  SunOutlined,
} from '@ant-design/icons';
import type { GetProp, MenuProps } from 'antd';
import { usePathname, useRouter } from 'next/navigation';
import { ROUTER_MAP } from '../lib/constant';
import { useTheme } from '../lib/store/theme';

type MenuItem = GetProp<MenuProps, 'items'>[number];

export default function Aside() {
  const router = useRouter();
  const pathname = usePathname();
  const { switchTheme, theme } = useTheme();

  const items: MenuItem[] = [
    {
      key: ROUTER_MAP['/file_crypto'].path,
      icon: <LockOutlined />,
      label: ROUTER_MAP['/file_crypto'].title,
    },
    {
      key: ROUTER_MAP['/text_crypto'].path,
      icon: <SafetyCertificateOutlined />,
      label: ROUTER_MAP['/text_crypto'].title,
    },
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
  ];

  const selectedKey = items.find((item) => item?.key === pathname)?.key ?? ROUTER_MAP['/file_crypto'].path;

  return (
    <div className="h-full flex flex-col justify-between">
      <Menu
        selectedKeys={[String(selectedKey)]}
        inlineIndent={24}
        mode="inline"
        items={items}
        onClick={({ key }) => router.push(key)}
      />
      <div className="flex flex-col items-center mb-4">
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
