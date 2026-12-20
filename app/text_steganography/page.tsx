import React from 'react';
import { Card, Tabs, TabsProps } from 'antd';
import TextSteganography from './TextSteganography';
import SensitiveWords from './SensitiveWords';

export default function Steganography() {
  const items: TabsProps['items'] = [
    {
      key: 'text',
      label: '文本隐写',
      children: <TextSteganography />,
    },
    {
      key: 'sensitive-words',
      label: '敏感词绕过',
      children: <SensitiveWords />,
    },
  ];

  return (
    <div className="app-page">
      <Card className="app-card">
      <Tabs
        defaultActiveKey="text"
        type="card"
        items={items}
      />
      </Card>
    </div>
  );
}
