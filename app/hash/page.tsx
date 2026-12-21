'use client';

import React, { useState } from 'react';
import { Alert, Button, Card, Form, Input, message, Select } from 'antd';
import { CopyOutlined, DeleteOutlined, ImportOutlined } from '@ant-design/icons';
import { CryptoError } from '../lib/crypto';
import { HASH_ALGORITHMS, computeHash, getHashAlgorithm } from '../lib/encoding/hash';
import { copyToClipboard } from '../lib/platform/clipboard';

const { TextArea } = Input;

function HashPanel() {
  const [messageApi, contextHolder] = message.useMessage();
  const [hashId, setHashId] = useState('sha256');
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');

  const handleCompute = () => {
    try {
      setOutputText(computeHash(hashId, inputText));
    } catch (error) {
      messageApi.error(error instanceof CryptoError || error instanceof Error ? error.message : '计算摘要失败');
    }
  };

  const handleCopy = async () => {
    if (outputText.length === 0) {
      messageApi.warning('暂无摘要可复制');
      return;
    }

    try {
      await copyToClipboard(outputText);
      messageApi.success('摘要已复制');
    } catch {
      messageApi.error('复制失败，请手动选中复制');
    }
  };

  return (
    <div>
      {contextHolder}
      <Form layout="vertical">
        <Form.Item label="摘要算法">
          <div data-testid="hash-select">
            <Select
              size="large"
              style={{ width: '100%', maxWidth: 420 }}
              value={hashId}
              onChange={(value) => {
                setHashId(value);
                setOutputText('');
              }}
              options={HASH_ALGORITHMS.map((algorithm) => ({
                value: algorithm.id,
                label: algorithm.name,
              }))}
            />
          </div>
          <div className="mt-2 text-sm opacity-70">{getHashAlgorithm(hashId).description}</div>
        </Form.Item>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Form.Item label="输入文本">
            <TextArea
              rows={8}
              value={inputText}
              placeholder="请输入要计算摘要的文本..."
              data-testid="hash-input"
              onChange={(event) => setInputText(event.currentTarget.value)}
            />
          </Form.Item>
          <Form.Item label="摘要结果（十六进制）">
            <TextArea
              rows={8}
              value={outputText}
              placeholder="摘要结果在此显示..."
              data-testid="hash-output"
              onChange={(event) => setOutputText(event.currentTarget.value)}
            />
          </Form.Item>
        </div>

        <Form.Item style={{ marginBottom: 0 }}>
          <div className="flex flex-wrap gap-2">
            <Button
              type="primary"
              size="large"
              icon={<ImportOutlined />}
              data-testid="hash-compute"
              onClick={handleCompute}
            >
              计算摘要
            </Button>
            <Button
              size="large"
              icon={<CopyOutlined />}
              data-testid="hash-copy"
              onClick={() => void handleCopy()}
            >
              复制摘要
            </Button>
            <Button
              size="large"
              icon={<DeleteOutlined />}
              data-testid="hash-clear"
              onClick={() => {
                setInputText('');
                setOutputText('');
              }}
            >
              清空
            </Button>
          </div>
        </Form.Item>
      </Form>
    </div>
  );
}

export default function HashPage() {
  return (
    <div className="app-page">
      <Alert
        type="info"
        showIcon
        title="摘要 / 哈希（指纹）"
        description="摘要用于校验数据是否发生变化，结果不可逆、不能还原原文，也不是加密；MD5 / SHA-1 已不适合用于安全场景，请勿用于保护敏感数据。"
      />
      <Card title="计算摘要" className="app-card">
        <HashPanel />
      </Card>
    </div>
  );
}
