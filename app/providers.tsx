'use client';

import React, { useEffect } from 'react';
import { AntdRegistry } from '@ant-design/nextjs-registry';
import { App as AntdApp, ConfigProvider, Layout } from 'antd';
import { AboutDialogProvider } from './components/AboutDialogProvider';
import { UpdateProvider } from './components/UpdateProvider';
import { useTheme } from './lib/store/theme';

const { Content, Header, Sider } = Layout;

const layoutStyle: React.CSSProperties = {
  height: '100vh',
  overflow: 'hidden',
};

const innerLayoutStyle: React.CSSProperties = {
  overflow: 'hidden',
  minWidth: 0,
};

const headerStyle: React.CSSProperties = {
  height: 48,
  lineHeight: 'normal',
  padding: 0,
};

const contentStyle: React.CSSProperties = {
  overflow: 'auto',
  height: 'calc(100vh - 48px)',
  minWidth: 0,
};

const siderStyle: React.CSSProperties = {
  height: '100vh',
  overflow: 'hidden',
};

export default function AppProviders(props: {
  children: React.ReactNode;
  aside: React.ReactNode;
  header: React.ReactNode;
}) {
  const { theme, algorithm, init } = useTheme();

  // 主题需要在客户端读取 localStorage，因此放在 effect 中初始化，避免 SSR 水合不一致。
  useEffect(() => {
    init();
  }, [init]);

  return (
    <AntdRegistry>
      <ConfigProvider theme={{ algorithm }}>
        <AntdApp>
          <UpdateProvider>
            <AboutDialogProvider>
              <Layout style={layoutStyle}>
                <Sider
                  style={siderStyle}
                  width={220}
                  collapsedWidth={72}
                  breakpoint="lg"
                  theme={theme}
                >
                  {props.aside}
                </Sider>
                <Layout style={innerLayoutStyle}>
                  <Header style={headerStyle}>{props.header}</Header>
                  <Content className={`${theme} p-4 lg:p-6`} style={contentStyle}>
                    {props.children}
                  </Content>
                </Layout>
              </Layout>
            </AboutDialogProvider>
          </UpdateProvider>
        </AntdApp>
      </ConfigProvider>
    </AntdRegistry>
  );
}
