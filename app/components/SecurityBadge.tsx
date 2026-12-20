'use client';

import React from 'react';
import { CheckCircleOutlined, WarningOutlined } from '@ant-design/icons';
import { Tag } from 'antd';
import type { AlgorithmMeta } from '../lib/crypto/types';

export default function SecurityBadge({ algorithm }: { algorithm: AlgorithmMeta }) {
  return (
    <Tag
      color={algorithm.secure ? 'success' : 'error'}
      icon={algorithm.secure ? <CheckCircleOutlined /> : <WarningOutlined />}
      data-testid="security-tag"
      style={{ marginInlineEnd: 0 }}
    >
      {algorithm.secure ? '安全' : '不安全'}
    </Tag>
  );
}
