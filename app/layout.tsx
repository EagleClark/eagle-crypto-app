import type { Metadata } from 'next';
import './globals.css';
import AppProviders from './providers';

export const metadata: Metadata = {
  title: 'eagle-crypto-app',
  description: 'Tauri + Next.js 加解密、文本隐写与图片隐写学习工具',
};

export default function RootLayout(props: {
  children: React.ReactNode;
  aside: React.ReactNode;
  header: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>
        <AppProviders aside={props.aside} header={props.header}>
          {props.children}
        </AppProviders>
      </body>
    </html>
  );
}
