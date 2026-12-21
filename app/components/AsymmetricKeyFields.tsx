'use client';

import React from 'react';
import { Button, Form, Input, Typography } from 'antd';
import { KeyOutlined } from '@ant-design/icons';
import type { EncryptionAlgorithmMeta } from '../lib/crypto/catalog';
import { getAsymmetricKeyPlaceholders } from '../lib/crypto/catalog';
import KeyFileImport from './KeyFileImport';

const { TextArea } = Input;

interface AsymmetricKeyFieldsProps {
  algorithm: EncryptionAlgorithmMeta;
  publicKey: string;
  privateKey: string;
  onPublicKeyChange: (value: string) => void;
  onPrivateKeyChange: (value: string) => void;
  onGenerateKeyPair: () => void;
  generating: boolean;
  testIdPrefix: string;
}

export default function AsymmetricKeyFields({
  algorithm,
  publicKey,
  privateKey,
  onPublicKeyChange,
  onPrivateKeyChange,
  onGenerateKeyPair,
  generating,
  testIdPrefix,
}: AsymmetricKeyFieldsProps) {
  const placeholders = getAsymmetricKeyPlaceholders(algorithm.id);

  return (
    <>
      <div className="mb-3">
        <Typography.Text type="secondary">
          非对称算法：加密使用公钥或 X.509 证书，解密使用对应私钥。支持直接粘贴密钥/证书，
          或导入 PEM / CRT / KEY 文件。
        </Typography.Text>
      </div>

      <Form.Item label="公钥 / 证书（加密用）">
        <TextArea
          rows={3}
          value={publicKey}
          placeholder={placeholders.publicKey}
          data-testid={`${testIdPrefix}-public-key`}
          style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
          onChange={(event) => onPublicKeyChange(event.currentTarget.value)}
        />
      </Form.Item>

      <Form.Item label="私钥（解密用）">
        <TextArea
          rows={3}
          value={privateKey}
          placeholder={placeholders.privateKey}
          data-testid={`${testIdPrefix}-private-key`}
          style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
          onChange={(event) => onPrivateKeyChange(event.currentTarget.value)}
        />
      </Form.Item>

      <Form.Item className="app-form-actions">
        <div className="flex flex-wrap gap-2">
          <Button
            type="primary"
            size="large"
            icon={<KeyOutlined />}
            loading={generating}
            data-testid={`${testIdPrefix}-generate-keypair`}
            onClick={onGenerateKeyPair}
          >
            生成密钥对
          </Button>
          <KeyFileImport
            label="导入公钥/证书"
            size="large"
            testId={`${testIdPrefix}-public-key-import`}
            onLoaded={(text) => onPublicKeyChange(text)}
          />
          <KeyFileImport
            label="导入私钥"
            size="large"
            testId={`${testIdPrefix}-private-key-import`}
            onLoaded={(text) => onPrivateKeyChange(text)}
          />
        </div>
      </Form.Item>
    </>
  );
}
