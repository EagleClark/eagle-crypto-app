'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Button, Form, Input, message } from 'antd';
import { DeleteOutlined, LockOutlined, UnlockOutlined } from '@ant-design/icons';
import AlgorithmDirectory from '../components/AlgorithmDirectory';
import AlgorithmSecurityAlert from '../components/AlgorithmSecurityAlert';
import AlgorithmSelect from '../components/AlgorithmSelect';
import {
  CryptoError,
  decryptText,
  encryptText,
  getAlgorithmMeta,
  listAlgorithmMeta,
} from '../lib/crypto';

const { TextArea } = Input;

const TEXT_ALGORITHMS = listAlgorithmMeta({ textMode: true });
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
    // 让按钮 loading 状态先渲染，再执行同步的密钥派生与加密。
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = encryptText(algorithmId, plainText, secretKey);
      setCipherText(result);
      setOutputText('');
      messageApi.success('加密成功');
    } catch (error) {
      messageApi.error(error instanceof CryptoError ? error.message : '加密失败，请检查输入');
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
      const result = decryptText(algorithmId, cipherText, secretKey);
      setOutputText(result);
      messageApi.success('解密成功');
    } catch (error) {
      messageApi.error(error instanceof CryptoError ? error.message : '解密失败，请检查密钥与密文');
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setPlainText('');
    setCipherText('');
    setOutputText('');
    setSecretKey('');
  };

  return (
    <div>
      {contextHolder}
      <div className="max-w-4xl space-y-4">
        <Alert
          type="info"
          showIcon
          title="文本加解密"
          description="选择算法后输入口令即可加密文本。标记为「安全」的算法带有完整性校验；标记为「不安全」的算法仅用于教学演示或兼容旧数据，请勿用于保护重要信息。"
        />

        <Form layout="vertical">
          <Form.Item label="加解密算法">
            <AlgorithmSelect
              algorithms={TEXT_ALGORITHMS}
              value={algorithmId}
              onChange={setAlgorithmId}
              testId="text-algorithm-select"
            />
          </Form.Item>

          <Form.Item>
            <AlgorithmSecurityAlert algorithm={algorithm} />
          </Form.Item>

          <Form.Item label="密钥 / 口令">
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

          <Form.Item label="明文">
            <TextArea
              rows={4}
              value={plainText}
              placeholder="请输入要加密的文本..."
              data-testid="text-crypto-plain"
              onChange={(event) => setPlainText(event.currentTarget.value)}
            />
          </Form.Item>

          <Form.Item>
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
                icon={<UnlockOutlined />}
                loading={loading}
                data-testid="text-crypto-decrypt"
                onClick={handleDecrypt}
              >
                解密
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

          <Form.Item
            label="密文（复制此内容用于解密）"
            extra={algorithm.secure ? '密文为 Base64 编码的带算法标识封装。' : undefined}
          >
            <TextArea
              rows={4}
              value={cipherText}
              placeholder="加密结果在此显示，也可以粘贴密文进行解密..."
              data-testid="text-crypto-cipher"
              onChange={(event) => setCipherText(event.currentTarget.value)}
            />
          </Form.Item>

          <Form.Item label="解密结果">
            <TextArea
              rows={4}
              value={outputText}
              placeholder="解密结果在此显示..."
              data-testid="text-crypto-output"
              onChange={(event) => setOutputText(event.currentTarget.value)}
            />
          </Form.Item>
        </Form>

        <AlgorithmDirectory algorithms={TEXT_ALGORITHMS} />
      </div>
    </div>
  );
}
