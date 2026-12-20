'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Button, Card, Form, Input, message } from 'antd';
import {
  CopyOutlined,
  DeleteOutlined,
  LockOutlined,
  UnlockOutlined,
} from '@ant-design/icons';
import AlgorithmDirectory from '../components/AlgorithmDirectory';
import AlgorithmSecurityAlert from '../components/AlgorithmSecurityAlert';
import AlgorithmSelect from '../components/AlgorithmSelect';
import {
  CryptoError,
  getAlgorithmMeta,
  listAlgorithmMeta,
} from '../lib/crypto';
import { decryptTextRuntime, encryptTextRuntime } from '../lib/crypto/runtime';
import { copyToClipboard } from '../lib/platform/clipboard';

const { TextArea } = Input;

const TEXT_ALGORITHMS = listAlgorithmMeta({ textMode: true })
  .filter((algorithm) => algorithm.category !== 'encoding');
const DEFAULT_ALGORITHM = 'aes-256-gcm';

export default function TextCryptoPage() {
  const [messageApi, contextHolder] = message.useMessage();
  const [algorithmId, setAlgorithmId] = useState(DEFAULT_ALGORITHM);
  const [secretKey, setSecretKey] = useState('');
  const [plainText, setPlainText] = useState('');
  const [cipherText, setCipherText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [loading, setLoading] = useState(false);
  const algorithm = useMemo(() => getAlgorithmMeta(algorithmId), [algorithmId]);

  const handleEncrypt = async () => {
    if (plainText.length === 0) {
      messageApi.warning('请输入要加密的明文');
      return;
    }

    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = await encryptTextRuntime(algorithmId, plainText, secretKey);
      setCipherText(result);
      setOutputText('');
      messageApi.success('加密成功');
    } catch (error) {
      messageApi.error(
        error instanceof CryptoError || error instanceof Error
          ? error.message
          : '加密失败，请检查输入',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDecrypt = async () => {
    if (cipherText.trim().length === 0) {
      messageApi.warning('请输入要解密的密文');
      return;
    }

    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = await decryptTextRuntime(algorithmId, cipherText, secretKey);
      setOutputText(result);
      messageApi.success('解密成功');
    } catch (error) {
      messageApi.error(
        error instanceof CryptoError || error instanceof Error
          ? error.message
          : '解密失败，请检查密钥与密文',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (cipherText.length === 0) {
      messageApi.warning('暂无密文可复制');
      return;
    }

    try {
      await copyToClipboard(cipherText);
      messageApi.success('密文已复制');
    } catch {
      messageApi.error('复制失败，请手动选中复制');
    }
  };

  const handleClear = () => {
    setPlainText('');
    setCipherText('');
    setOutputText('');
    setSecretKey('');
  };

  return (
    <div className="mx-auto w-full max-w-[1680px]">
      {contextHolder}
      <div className="space-y-4">
        <Alert
          type="info"
          showIcon
          title="文本加密 / 解密"
          description="这里只处理文本内容，与「文件加密/解密」分开。「编码」页面（Base64、Hex 等）只是编码而非加密，不提供安全级别标记。"
        />

        <Card title="算法与密钥">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="space-y-4">
              <Form layout="vertical">
                <Form.Item label="加解密算法" style={{ marginBottom: 12 }}>
                  <AlgorithmSelect
                    algorithms={TEXT_ALGORITHMS}
                    value={algorithmId}
                    onChange={setAlgorithmId}
                    testId="text-algorithm-select"
                  />
                </Form.Item>
              </Form>
              <AlgorithmSecurityAlert algorithm={algorithm} />
            </div>

            <Form layout="vertical">
              <Form.Item label="密钥 / 口令（加密与解密共用）" style={{ marginBottom: 0 }}>
                <Input.Password
                  size="large"
                  value={secretKey}
                  disabled={!algorithm.keyRequired}
                  placeholder={
                    algorithm.keyPlaceholder
                    ?? (algorithm.keyRequired ? '请输入密钥' : '该算法不需要密钥')
                  }
                  autoComplete="new-password"
                  data-testid="text-crypto-key"
                  onChange={(event) => setSecretKey(event.currentTarget.value)}
                />
              </Form.Item>
            </Form>
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card title="加密（明文 → 密文）">
            <Form layout="vertical">
              <Form.Item label="明文">
                <TextArea
                  rows={8}
                  value={plainText}
                  placeholder="请输入要加密的文本..."
                  data-testid="text-crypto-plain"
                  onChange={(event) => setPlainText(event.currentTarget.value)}
                />
              </Form.Item>

              <Form.Item style={{ marginBottom: 0 }}>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="primary"
                    size="large"
                    icon={<LockOutlined />}
                    loading={loading}
                    data-testid="text-crypto-encrypt"
                    onClick={handleEncrypt}
                  >
                    加密
                  </Button>
                  <Button
                    size="large"
                    icon={<DeleteOutlined />}
                    data-testid="text-crypto-clear"
                    onClick={handleClear}
                  >
                    清空
                  </Button>
                </div>
              </Form.Item>
            </Form>
          </Card>

          <Card title="解密（密文 → 明文）">
            <Form layout="vertical">
              <Form.Item label="密文（加密结果会显示在这里，也可以粘贴密文进行解密）">
                <TextArea
                  rows={4}
                  value={cipherText}
                  placeholder="加密结果在此显示，也可以粘贴密文进行解密..."
                  data-testid="text-crypto-cipher"
                  onChange={(event) => setCipherText(event.currentTarget.value)}
                />
              </Form.Item>

              <Form.Item style={{ marginBottom: 12 }}>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="large"
                    icon={<UnlockOutlined />}
                    loading={loading}
                    data-testid="text-crypto-decrypt"
                    onClick={handleDecrypt}
                  >
                    解密
                  </Button>
                  <Button
                    size="large"
                    icon={<CopyOutlined />}
                    data-testid="text-crypto-copy"
                    onClick={handleCopy}
                  >
                    复制密文
                  </Button>
                </div>
              </Form.Item>

              <Form.Item label="解密结果" style={{ marginBottom: 0 }}>
                <TextArea
                  rows={4}
                  value={outputText}
                  placeholder="解密结果在此显示..."
                  data-testid="text-crypto-output"
                  onChange={(event) => setOutputText(event.currentTarget.value)}
                />
              </Form.Item>
            </Form>
          </Card>
        </div>

        <AlgorithmDirectory algorithms={TEXT_ALGORITHMS} />
      </div>
    </div>
  );
}
