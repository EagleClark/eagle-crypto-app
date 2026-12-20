'use client';

import React from 'react';
import { Alert, Space } from 'antd';
import SecurityBadge from './SecurityBadge';

export interface SecurityInfo {
  name: string;
  secure: boolean;
  securityNote: string;
  description: string;
}

export default function AlgorithmSecurityAlert({ algorithm }: { algorithm: SecurityInfo }) {
  return (
    <Alert
      data-testid="algorithm-security-alert"
      type={algorithm.secure ? 'success' : 'warning'}
      showIcon
      title={
        <Space wrap>
          <span>{algorithm.name}</span>
          <SecurityBadge algorithm={algorithm} />
        </Space>
      }
      description={
        <div>
          <div>{algorithm.description}</div>
          <div style={{ marginTop: 4 }}>{algorithm.securityNote}</div>
        </div>
      }
    />
  );
}
