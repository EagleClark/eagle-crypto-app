'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Button, Card, Form, Input, message, Space, Typography } from 'antd';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  KeyOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import AlgorithmDirectory from '../components/AlgorithmDirectory';
import AlgorithmSecurityAlert from '../components/AlgorithmSecurityAlert';
import AlgorithmSelect from '../components/AlgorithmSelect';
import KeyFileImport from '../components/KeyFileImport';
import { CryptoError } from '../lib/crypto';
import {
  SIGNATURE_ALGORITHMS,
  getSignatureAlgorithm,
} from '../lib/signature';
import {
  generateSignatureKeyPairRuntime,
  signMessageRuntime,
  verifyMessageRuntime,
} from '../lib/signature/runtime';
import { copyToClipboard } from '../lib/platform/clipboard';

const { TextArea } = Input;

export default function SignaturePage() {
  const [messageApi, contextHolder] = message.useMessage();
  const [algorithmId, setAlgorithmId] = useState('ed25519');
  const [privateKey, setPrivateKey] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [messageText, setMessageText] = useState('');
  const [signature, setSignature] = useState('');
  const [verifyStatus, setVerifyStatus] = useState<'valid' | 'invalid' | null>(null);
  const [loading, setLoading] = useState(false);
  const algorithm = useMemo(() => getSignatureAlgorithm(algorithmId), [algorithmId]);
  const isSharedSecret = algorithm.keyType === 'shared-secret';

  const handleAlgorithmChange = (nextAlgorithmId: string) => {
    setAlgorithmId(nextAlgorithmId);
    setPrivateKey('');
    setPublicKey('');
    setSignature('');
    setVerifyStatus(null);
  };

  const handleGenerateKeypair = async () => {
    setLoading(true);

    try {
      const keyPair = await generateSignatureKeyPairRuntime(algorithmId);
      setPrivateKey(keyPair.privateKey);
      setPublicKey(keyPair.publicKey);
      setSignature('');
      setVerifyStatus(null);
      messageApi.success(isSharedSecret ? '共享密钥已生成' : '密钥对已生成');
    } catch (error) {
      messageApi.error(
        error instanceof CryptoError || error instanceof Error ? error.message : '生成密钥失败',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSign = async () => {
    if (messageText.length === 0) {
      messageApi.warning('请输入要签名的消息');
      return;
    }

    if (privateKey.length === 0) {
      messageApi.error(isSharedSecret ? '请输入共享密钥' : '请输入私钥');
      return;
    }

    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = await signMessageRuntime(algorithmId, privateKey, messageText);
      setSignature(result);
      setVerifyStatus(null);
      messageApi.success('签名成功');
    } catch (error) {
      messageApi.error(
        error instanceof CryptoError || error instanceof Error ? error.message : '签名失败',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    if (messageText.length === 0) {
      messageApi.warning('请输入要验证的消息');
      return;
    }

    const verifyKey = isSharedSecret ? privateKey : publicKey;

    if (verifyKey.length === 0) {
      messageApi.error(isSharedSecret ? '请输入共享密钥' : '请输入公钥');
      return;
    }

    if (signature.trim().length === 0) {
      messageApi.warning('请输入签名');
      return;
    }

    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const valid = await verifyMessageRuntime(
        algorithmId,
        verifyKey,
        messageText,
        signature.trim(),
      );
      setVerifyStatus(valid ? 'valid' : 'invalid');
      messageApi[valid ? 'success' : 'error'](valid ? '签名有效' : '签名无效');
    } catch (error) {
      setVerifyStatus('invalid');
      messageApi.error(
        error instanceof CryptoError || error instanceof Error ? error.message : '验证失败',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (signature.length === 0) {
      messageApi.warning('暂无签名可复制');
      return;
    }

    try {
      await copyToClipboard(signature);
      messageApi.success('签名已复制');
    } catch {
      messageApi.error('复制失败，请手动选中复制');
    }
  };

  const handleClear = () => {
    setMessageText('');
    setSignature('');
    setVerifyStatus(null);
  };

  return (
    <div className="app-page">
      {contextHolder}
      <Alert
          type="info"
          showIcon
          title="数字签名"
          description="签名使用私钥，验签使用公钥或证书；请妥善保管私钥。任何对消息或签名的修改都会导致验签失败。"
        />

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card title="算法与密钥" className="app-card">
            <Form layout="vertical">
              <Form.Item label="签名算法">
                <AlgorithmSelect
                  algorithms={SIGNATURE_ALGORITHMS}
                  value={algorithmId}
                  onChange={handleAlgorithmChange}
                  testId="signature-algorithm-select"
                />
              </Form.Item>

              <Form.Item>
                <AlgorithmSecurityAlert algorithm={algorithm} />
              </Form.Item>

              {isSharedSecret ? (
                <Form.Item label="共享密钥（签名与验签共用）">
                  <Input.Password
                    size="large"
                    value={privateKey}
                    placeholder="请输入共享密钥，或点击下方按钮生成"
                    autoComplete="new-password"
                    data-testid="signature-private-key"
                    onChange={(event) => setPrivateKey(event.currentTarget.value)}
                  />
                </Form.Item>
              ) : (
                <>
                  <Form.Item label="私钥（用于签名，请妥善保管）">
                    <TextArea
                      rows={4}
                      value={privateKey}
                      placeholder={algorithm.privateKeyPlaceholder ?? '请输入私钥，或点击下方按钮生成密钥对'}
                      style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
                      data-testid="signature-private-key"
                      onChange={(event) => setPrivateKey(event.currentTarget.value)}
                    />
                  </Form.Item>
                  <Form.Item label="公钥（用于验签，可以公开）">
                    <TextArea
                      rows={4}
                      value={publicKey}
                      placeholder={algorithm.publicKeyPlaceholder ?? '请输入公钥或证书，或点击下方按钮生成密钥对'}
                      style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
                      data-testid="signature-public-key"
                      onChange={(event) => setPublicKey(event.currentTarget.value)}
                    />
                  </Form.Item>
                  <Typography.Paragraph type="secondary" style={{ marginTop: -4 }}>
                    公钥字段可以直接粘贴 X.509 证书（PEM，支持 RSA / ECDSA / SM2 / Ed25519 证书），
                    私钥字段支持 PKCS#8 / SEC1 PEM、Base64 或十六进制格式。
                  </Typography.Paragraph>
                </>
              )}

              <Form.Item className="app-form-actions" style={{ marginBottom: 0 }}>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="primary"
                    size="large"
                    icon={isSharedSecret ? <KeyOutlined /> : <SafetyCertificateOutlined />}
                    loading={loading}
                    data-testid="signature-generate-keypair"
                    onClick={handleGenerateKeypair}
                  >
                    {isSharedSecret ? '生成共享密钥' : '生成密钥对'}
                  </Button>
                  {!isSharedSecret && (
                    <>
                      <KeyFileImport
                        label="导入私钥"
                        size="large"
                        testId="signature-private-key-import"
                        onLoaded={(text) => setPrivateKey(text)}
                      />
                      <KeyFileImport
                        label="导入公钥/证书"
                        size="large"
                        testId="signature-public-key-import"
                        onLoaded={(text) => setPublicKey(text)}
                      />
                    </>
                  )}
                </div>
              </Form.Item>
            </Form>
          </Card>

          <Card title="签名与验证" className="app-card">
            <Form layout="vertical">
              <Form.Item label="消息内容">
                <TextArea
                  rows={5}
                  value={messageText}
                  placeholder="请输入要签名或验证的消息..."
                  data-testid="signature-message"
                  onChange={(event) => setMessageText(event.currentTarget.value)}
                />
              </Form.Item>

              <Form.Item className="app-form-actions">
                <Space wrap>
                  <Button
                    type="primary"
                    size="large"
                    icon={<LockOutlined />}
                    loading={loading}
                    data-testid="signature-sign"
                    onClick={handleSign}
                  >
                    签名
                  </Button>
                  <Button
                    size="large"
                    icon={<CheckCircleOutlined />}
                    loading={loading}
                    data-testid="signature-verify"
                    onClick={handleVerify}
                  >
                    验证签名
                  </Button>
                  <Button
                    size="large"
                    icon={<DeleteOutlined />}
                    data-testid="signature-clear"
                    onClick={handleClear}
                  >
                    清空
                  </Button>
                </Space>
              </Form.Item>

              <Form.Item label="签名结果（Base64）">
                <TextArea
                  rows={3}
                  value={signature}
                  placeholder="签名结果在此显示，也可以粘贴签名进行验证..."
                  data-testid="signature-value"
                  onChange={(event) => setSignature(event.currentTarget.value)}
                />
              </Form.Item>

              <Form.Item className="app-form-actions" style={{ marginBottom: 0 }}>
                <Button
                  size="large"
                  icon={<CopyOutlined />}
                  data-testid="signature-copy"
                  onClick={handleCopy}
                >
                  复制签名
                </Button>
              </Form.Item>
            </Form>

            {verifyStatus && (
              <Alert
                style={{ marginTop: 16 }}
                data-testid="signature-verify-result"
                type={verifyStatus === 'valid' ? 'success' : 'error'}
                showIcon
                icon={verifyStatus === 'valid' ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
                title={verifyStatus === 'valid' ? '签名有效：消息未被篡改' : '签名无效：消息或签名不匹配'}
              />
            )}
          </Card>
        </div>

        <AlgorithmDirectory algorithms={SIGNATURE_ALGORITHMS} />
    </div>
  );
}
