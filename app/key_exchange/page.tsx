'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Button, Card, Form, Input, message, Space, Typography } from 'antd';
import {
  CopyOutlined,
  DeleteOutlined,
  KeyOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import AlgorithmDirectory from '../components/AlgorithmDirectory';
import AlgorithmSecurityAlert from '../components/AlgorithmSecurityAlert';
import AlgorithmSelect from '../components/AlgorithmSelect';
import KeyFileImport from '../components/KeyFileImport';
import { CryptoError } from '../lib/crypto';
import { ECDH_ALGORITHMS, getEcdhAlgorithm } from '../lib/ecdh';
import {
  computeSharedSecretRuntime,
  generateEcdhKeyPairRuntime,
} from '../lib/ecdh/runtime';
import { copyToClipboard } from '../lib/platform/clipboard';

const { TextArea } = Input;

export default function KeyExchangePage() {
  const [messageApi, contextHolder] = message.useMessage();
  const [algorithmId, setAlgorithmId] = useState('ecdh-p256');
  const [privateKey, setPrivateKey] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [sharedSecret, setSharedSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const algorithm = useMemo(() => getEcdhAlgorithm(algorithmId), [algorithmId]);

  const handleAlgorithmChange = (nextAlgorithmId: string) => {
    setAlgorithmId(nextAlgorithmId);
    setPrivateKey('');
    setPublicKey('');
    setSharedSecret('');
  };

  const handleGenerateKeypair = async () => {
    setLoading(true);

    try {
      const keyPair = await generateEcdhKeyPairRuntime(algorithmId);
      setPrivateKey(keyPair.privateKey);
      setPublicKey(keyPair.publicKey);
      setSharedSecret('');
      messageApi.success('ECDH 密钥对已生成');
    } catch (error) {
      messageApi.error(
        error instanceof CryptoError || error instanceof Error ? error.message : '生成密钥对失败',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCompute = async () => {
    if (privateKey.trim().length === 0) {
      messageApi.error('请输入自己的私钥');
      return;
    }

    if (publicKey.trim().length === 0) {
      messageApi.error('请输入对方的公钥或证书');
      return;
    }

    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = await computeSharedSecretRuntime(algorithmId, privateKey, publicKey);
      setSharedSecret(result);
      messageApi.success('共享密钥已计算');
    } catch (error) {
      setSharedSecret('');
      messageApi.error(
        error instanceof CryptoError || error instanceof Error ? error.message : '共享密钥计算失败',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (sharedSecret.length === 0) {
      messageApi.warning('暂无共享密钥可复制');
      return;
    }

    try {
      await copyToClipboard(sharedSecret);
      messageApi.success('共享密钥已复制');
    } catch {
      messageApi.error('复制失败，请手动选中复制');
    }
  };

  const handleClear = () => {
    setPrivateKey('');
    setPublicKey('');
    setSharedSecret('');
  };

  return (
    <div className="app-page">
      {contextHolder}
      <Alert
        type="info"
        showIcon
        title="ECDH 密钥协商"
        description="双方各自生成一对密钥并交换公钥，然后用自己的私钥和对方的公钥计算共享密钥。请确认对方公钥来源可信，避免中间人替换公钥；共享密钥请妥善保管，不要通过不安全渠道发送。"
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="算法与密钥" className="app-card">
          <Form layout="vertical">
            <Form.Item label="密钥协商算法">
              <AlgorithmSelect
                algorithms={ECDH_ALGORITHMS}
                value={algorithmId}
                onChange={handleAlgorithmChange}
                testId="ecdh-algorithm-select"
              />
            </Form.Item>

            <Form.Item>
              <AlgorithmSecurityAlert algorithm={algorithm} />
            </Form.Item>

            <Form.Item label="自己的私钥（请妥善保管）">
              <TextArea
                rows={4}
                value={privateKey}
                placeholder={algorithm.privateKeyPlaceholder}
                style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
                data-testid="ecdh-private-key"
                onChange={(event) => setPrivateKey(event.currentTarget.value)}
              />
            </Form.Item>

            <Form.Item label="对方的公钥（或证书）">
              <TextArea
                rows={4}
                value={publicKey}
                placeholder={algorithm.publicKeyPlaceholder}
                style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
                data-testid="ecdh-public-key"
                onChange={(event) => setPublicKey(event.currentTarget.value)}
              />
            </Form.Item>

            <Typography.Paragraph type="secondary" style={{ marginTop: -4 }}>
              双方需要使用相同算法；公钥字段可以直接粘贴 X.509 证书（PEM），私钥字段支持 PKCS#8 / SEC1 PEM 或 Base64 格式。
            </Typography.Paragraph>

            <Form.Item style={{ marginBottom: 0 }}>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="primary"
                  size="large"
                  icon={<KeyOutlined />}
                  loading={loading}
                  data-testid="ecdh-generate-keypair"
                  onClick={() => void handleGenerateKeypair()}
                >
                  生成密钥对
                </Button>
                <KeyFileImport
                  label="导入私钥"
                  size="large"
                  testId="ecdh-private-key-import"
                  onLoaded={(text) => setPrivateKey(text)}
                />
                <KeyFileImport
                  label="导入公钥/证书"
                  size="large"
                  testId="ecdh-public-key-import"
                  onLoaded={(text) => setPublicKey(text)}
                />
              </div>
            </Form.Item>
          </Form>
          <Typography.Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0 }}>
            本页用于协商共享密钥；如需用 ECDH 加密或解密文本 / 文件，请在「文本加密/解密」或「文件加密/解密」页面选择 ECDH 混合加密算法。
          </Typography.Paragraph>
        </Card>

        <Card title="计算共享密钥" className="app-card">
          <Form layout="vertical">
            <Form.Item label="共享密钥（Base64）">
              <TextArea
                rows={8}
                readOnly
                value={sharedSecret}
                placeholder="计算结果显示在这里..."
                style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
                data-testid="ecdh-shared-secret"
              />
            </Form.Item>

            <Form.Item style={{ marginBottom: 0 }}>
              <Space wrap>
                <Button
                  type="primary"
                  size="large"
                  icon={<SwapOutlined />}
                  loading={loading}
                  data-testid="ecdh-compute"
                  onClick={() => void handleCompute()}
                >
                  计算共享密钥
                </Button>
                <Button
                  size="large"
                  icon={<CopyOutlined />}
                  data-testid="ecdh-copy"
                  onClick={() => void handleCopy()}
                >
                  复制共享密钥
                </Button>
                <Button
                  size="large"
                  icon={<DeleteOutlined />}
                  data-testid="ecdh-clear"
                  onClick={handleClear}
                >
                  清空
                </Button>
              </Space>
            </Form.Item>
          </Form>
        </Card>
      </div>

      <AlgorithmDirectory algorithms={ECDH_ALGORITHMS} />
    </div>
  );
}
