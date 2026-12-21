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
import AsymmetricKeyFields from '../components/AsymmetricKeyFields';
import { CryptoError } from '../lib/crypto';
import {
  getEncryptionAlgorithmMeta,
  listEncryptionAlgorithms,
} from '../lib/crypto/catalog';
import {
  decryptTextRuntime,
  encryptTextRuntime,
  generateEncryptionKeyPairRuntime,
} from '../lib/crypto/runtime';
import { copyToClipboard } from '../lib/platform/clipboard';

const { TextArea } = Input;

const TEXT_ALGORITHMS = listEncryptionAlgorithms({ textMode: true });
const DEFAULT_ALGORITHM = 'aes-256-gcm';

export default function TextCryptoPage() {
  const [messageApi, contextHolder] = message.useMessage();
  const [algorithmId, setAlgorithmId] = useState(DEFAULT_ALGORITHM);
  const [secretKey, setSecretKey] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [plainText, setPlainText] = useState('');
  const [cipherText, setCipherText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const algorithm = useMemo(() => getEncryptionAlgorithmMeta(algorithmId), [algorithmId]);
  const isAsymmetric = algorithm.keyType === 'keypair';

  const handleGenerateKeyPair = async () => {
    setGenerating(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const keyPair = await generateEncryptionKeyPairRuntime(algorithmId);
      setPublicKey(keyPair.publicKey);
      setPrivateKey(keyPair.privateKey);
      setCipherText('');
      setOutputText('');
      messageApi.success('密钥对已生成');
    } catch (error) {
      messageApi.error(
        error instanceof CryptoError || error instanceof Error ? error.message : '生成密钥对失败',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleEncrypt = async () => {
    if (plainText.length === 0) {
      messageApi.warning('请输入要加密的明文');
      return;
    }

    if (isAsymmetric && publicKey.trim().length === 0) {
      messageApi.error('请输入公钥或证书');
      return;
    }

    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = await encryptTextRuntime(
        algorithmId,
        plainText,
        isAsymmetric ? publicKey : secretKey,
      );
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

    if (isAsymmetric && privateKey.trim().length === 0) {
      messageApi.error('请输入私钥');
      return;
    }

    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = await decryptTextRuntime(
        algorithmId,
        cipherText,
        isAsymmetric ? privateKey : secretKey,
      );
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
    setPublicKey('');
    setPrivateKey('');
  };

  return (
    <div className="app-page">
      {contextHolder}
      <Alert
        type="info"
        showIcon
        title="文本加密 / 解密"
        description="请在加密前选择算法并填写对应密钥；密文只能使用相同算法与密钥解密。请妥善保存算法与密钥，丢失后无法恢复。"
      />

      <Card title="算法与密钥" className="app-card">
        <Form layout="vertical">
          <div className="grid grid-cols-1 gap-x-4 gap-y-4 xl:grid-cols-2">
            <Form.Item label="加解密算法" style={{ marginBottom: 0 }}>
              <AlgorithmSelect
                algorithms={TEXT_ALGORITHMS}
                value={algorithmId}
                onChange={setAlgorithmId}
                testId="text-algorithm-select"
              />
            </Form.Item>

            {!isAsymmetric && (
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
            )}
          </div>

          <div className="mt-4">
            <AlgorithmSecurityAlert algorithm={algorithm} />
          </div>

          {isAsymmetric && (
            <div className="mt-4">
              <AsymmetricKeyFields
                algorithm={algorithm}
                publicKey={publicKey}
                privateKey={privateKey}
                onPublicKeyChange={setPublicKey}
                onPrivateKeyChange={setPrivateKey}
                onGenerateKeyPair={() => void handleGenerateKeyPair()}
                generating={generating}
                testIdPrefix="text-crypto"
              />
            </div>
          )}
        </Form>
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="加密（明文 → 密文）" className="app-card">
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

            <Form.Item className="app-form-actions" style={{ marginBottom: 0 }}>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="primary"
                  size="large"
                  icon={<LockOutlined />}
                  loading={loading}
                  data-testid="text-crypto-encrypt"
                  onClick={() => void handleEncrypt()}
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

        <Card title="解密（密文 → 明文）" className="app-card">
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

            <Form.Item className="app-form-actions">
              <div className="flex flex-wrap gap-2">
                <Button
                  size="large"
                  icon={<UnlockOutlined />}
                  loading={loading}
                  data-testid="text-crypto-decrypt"
                  onClick={() => void handleDecrypt()}
                >
                  解密
                </Button>
                <Button
                  size="large"
                  icon={<CopyOutlined />}
                  data-testid="text-crypto-copy"
                  onClick={() => void handleCopy()}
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
  );
}
