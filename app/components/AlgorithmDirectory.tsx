'use client';

import React from 'react';
import { Collapse, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';

export interface DirectoryAlgorithm {
  id: string;
  name: string;
  secure: boolean;
  securityNote: string;
}

const columns: ColumnsType<DirectoryAlgorithm> = [
  {
    title: '算法',
    dataIndex: 'name',
    key: 'name',
    width: 200,
    render: (name: string, record) => (
      <div>
        <div>{name}</div>
        <div style={{ fontSize: 12, opacity: 0.65 }}>{record.id}</div>
      </div>
    ),
  },
  {
    title: '安全标记',
    dataIndex: 'secure',
    key: 'secure',
    width: 96,
    render: (secure: boolean) => (
      <Tag color={secure ? 'success' : 'error'}>{secure ? '安全' : '不安全'}</Tag>
    ),
  },
  {
    title: '安全说明',
    dataIndex: 'securityNote',
    key: 'securityNote',
  },
];

export default function AlgorithmDirectory({ algorithms }: { algorithms: readonly DirectoryAlgorithm[] }) {
  return (
    <Collapse
      data-testid="algorithm-directory"
      items={[
        {
          key: 'directory',
          label: `算法安全说明（共 ${algorithms.length} 种）`,
          children: (
            <Table<DirectoryAlgorithm>
              rowKey="id"
              size="small"
              pagination={false}
              columns={columns}
              dataSource={[...algorithms]}
              scroll={{ x: 720 }}
            />
          ),
        },
      ]}
    />
  );
}
