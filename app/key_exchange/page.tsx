'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Button, Card, Form, Input, message, Space, Tag, Typography } from 'antd';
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
import { computeSharedSecretRuntime, generateEcdhKeyPairRuntime } from '../lib/ecdh/runtime';
import { copyToClipboard } from '../lib/platform/clipboard';
import SharedSecretContent from './SharedSecretContent';

const { TextArea } = Input;

type KeySide = 'our' | 'peer';

export default function KeyExchangePage() {
  const [messageApi, contextHolder] = message.useMessage();
  const [algorithmId, setAlgorithmId] = useState('ecdh-p256');
  const [ourPrivateKey, setOurPrivateKey] = useState('');
  const [ourPublicKey, setOurPublicKey] = useState('');
  const [peerPrivateKey, setPeerPrivateKey] = useState('');
  const [peerPublicKey, setPeerPublicKey] = useState('');
  const [ourSharedSecret, setOurSharedSecret] = useState('');
  const [peerSharedSecret, setPeerSharedSecret] = useState('');
  const [loadingAction, setLoadingAction] = useState<'our' | 'peer' | 'compute' | null>(null);
  const algorithm = useMemo(() => getEcdhAlgorithm(algorithmId), [algorithmId]);
  const secretsComputed = ourSharedSecret.length > 0 && peerSharedSecret.length > 0;
  const secretsMatch = secretsComputed && ourSharedSecret === peerSharedSecret;

  const clearSharedSecrets = () => {
    setOurSharedSecret('');
    setPeerSharedSecret('');
  };

  const clearAll = () => {
    setOurPrivateKey('');
    setOurPublicKey('');
    setPeerPrivateKey('');
    setPeerPublicKey('');
    clearSharedSecrets();
  };

  const handleAlgorithmChange = (nextAlgorithmId: string) => {
    setAlgorithmId(nextAlgorithmId);
    clearAll();
  };

  const handleKeyChange = (side: KeySide, field: 'private' | 'public', value: string) => {
    if (side === 'our') {
      if (field === 'private') {
        setOurPrivateKey(value);
      } else {
        setOurPublicKey(value);
      }
    } else if (field === 'private') {
      setPeerPrivateKey(value);
    } else {
      setPeerPublicKey(value);
    }

    clearSharedSecrets();
  };

  const handleGenerate = async (side: KeySide) => {
    setLoadingAction(side);

    try {
      const keyPair = await generateEcdhKeyPairRuntime(algorithmId);

      if (side === 'our') {
        setOurPrivateKey(keyPair.privateKey);
        setOurPublicKey(keyPair.publicKey);
      } else {
        setPeerPrivateKey(keyPair.privateKey);
        setPeerPublicKey(keyPair.publicKey);
      }

      clearSharedSecrets();
      messageApi.success(side === 'our' ? '我方密钥对已生成' : '对方密钥对已生成');
    } catch (error) {
      messageApi.error(
        error instanceof CryptoError || error instanceof Error ? error.message : '生成密钥对失败',
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const handleCompute = async () => {
    if (ourPrivateKey.trim().length === 0 || ourPublicKey.trim().length === 0) {
      messageApi.error('请先准备我方密钥对');
      return;
    }

    if (peerPrivateKey.trim().length === 0 || peerPublicKey.trim().length === 0) {
      messageApi.error('请先准备对方密钥对');
      return;
    }

    setLoadingAction('compute');
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const [ourSecret, peerSecret] = await Promise.all([
        computeSharedSecretRuntime(algorithmId, ourPrivateKey, peerPublicKey),
        computeSharedSecretRuntime(algorithmId, peerPrivateKey, ourPublicKey),
      ]);
      setOurSharedSecret(ourSecret);
      setPeerSharedSecret(peerSecret);

      if (ourSecret === peerSecret) {
        messageApi.success('双方共享密钥一致');
      } else {
        messageApi.warning('双方共享密钥不一致，请检查双方的密钥是否匹配');
      }
    } catch (error) {
      clearSharedSecrets();
      messageApi.error(
        error instanceof CryptoError || error instanceof Error ? error.message : '共享密钥计算失败',
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const handleCopy = async () => {
    if (!secretsMatch) {
      messageApi.warning('请先计算共享密钥并确认双方结果一致');
      return;
    }

    try {
      await copyToClipboard(ourSharedSecret);
      messageApi.success('共享密钥已复制');
    } catch {
      messageApi.error('复制失败，请手动选中复制');
    }
  };

  const renderKeyPairCard = (side: KeySide) => {
    const isOurSide = side === 'our';
    const privateKey = isOurSide ? ourPrivateKey : peerPrivateKey;
    const publicKey = isOurSide ? ourPublicKey : peerPublicKey;
    const prefix = isOurSide ? 'ecdh-our' : 'ecdh-peer';
    const loading = loadingAction === side;

    return (
      <Card
        className="app-card"
        title={
          <Space>
            <span>{isOurSide ? '我方密钥对' : '对方密钥对'}</span>
            <Tag color={isOurSide ? 'blue' : 'default'}>{isOurSide ? '你操作' : '对方操作'}</Tag>
          </Space>
        }
      >
        <Form layout="vertical">
          <Typography.Paragraph type="secondary" style={{ marginTop: -4 }}>
            {isOurSide
              ? '你生成并保管自己的私钥，把自己的公钥交给对方。实际使用时不要向对方索要私钥。'
              : '由对方生成并保管自己的私钥，并把公钥交给你。这里同时展示对方私钥仅用于完整演示。'}
          </Typography.Paragraph>

          <Form.Item label="私钥（请妥善保管）">
            <TextArea
              rows={3}
              value={privateKey}
              placeholder={algorithm.privateKeyPlaceholder}
              style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
              data-testid={`${prefix}-private-key`}
              onChange={(event) => handleKeyChange(side, 'private', event.currentTarget.value)}
            />
          </Form.Item>

          <Form.Item label="公钥（可交给对方）">
            <TextArea
              rows={3}
              value={publicKey}
              placeholder={algorithm.publicKeyPlaceholder}
              style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
              data-testid={`${prefix}-public-key`}
              onChange={(event) => handleKeyChange(side, 'public', event.currentTarget.value)}
            />
          </Form.Item>

          <Form.Item className="app-form-actions" style={{ marginBottom: 0 }}>
            <div className="flex flex-wrap gap-2">
              <Button
                type="primary"
                size="large"
                icon={<KeyOutlined />}
                loading={loading}
                data-testid={`ecdh-generate-${side}-keypair`}
                onClick={() => void handleGenerate(side)}
              >
                {isOurSide ? '生成我方密钥对' : '生成对方密钥对'}
              </Button>
              <KeyFileImport
                label="导入私钥"
                size="large"
                testId={`${prefix}-private-key-import`}
                onLoaded={(text) => handleKeyChange(side, 'private', text)}
              />
              <KeyFileImport
                label="导入公钥/证书"
                size="large"
                testId={`${prefix}-public-key-import`}
                onLoaded={(text) => handleKeyChange(side, 'public', text)}
              />
            </div>
          </Form.Item>
        </Form>
      </Card>
    );
  };

  return (
    <div className="app-page">
      {contextHolder}
      <Alert
        type="info"
        showIcon
        title="ECDH 密钥协商与加密"
        description="完整流程：双方各自生成密钥对并交换公钥，然后各自用自己的私钥 + 对方公钥计算共享密钥；双方共享密钥一致后即可用它加密 / 解密文本或文件。页面同时展示对方私钥仅用于完整演示，实际使用时你只应持有自己的私钥。"
      />

      <Card title="算法与安全说明" className="app-card">
        <Form layout="vertical">
          <Form.Item label="密钥协商算法" style={{ marginBottom: 12 }}>
            <AlgorithmSelect
              algorithms={ECDH_ALGORITHMS}
              value={algorithmId}
              onChange={handleAlgorithmChange}
              testId="ecdh-algorithm-select"
            />
          </Form.Item>
          <AlgorithmSecurityAlert algorithm={algorithm} />
        </Form>
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {renderKeyPairCard('our')}
        {renderKeyPairCard('peer')}
      </div>

      <Card title="1. 计算并核对共享密钥" className="app-card">
        <Form layout="vertical">
          <Typography.Paragraph type="secondary" style={{ marginTop: -4 }}>
            实际使用时：你用自己的私钥 + 对方公钥计算；对方用对方私钥 + 你的公钥计算。两边结果必须完全一致。
          </Typography.Paragraph>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Form.Item label="我方计算（我方私钥 + 对方公钥）">
              <TextArea
                rows={3}
                readOnly
                value={ourSharedSecret}
                placeholder="点击“计算共享密钥”后显示..."
                style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
                data-testid="ecdh-our-shared-secret"
              />
            </Form.Item>
            <Form.Item label="对方计算（对方私钥 + 我方公钥）">
              <TextArea
                rows={3}
                readOnly
                value={peerSharedSecret}
                placeholder="点击“计算共享密钥”后显示..."
                style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
                data-testid="ecdh-peer-shared-secret"
              />
            </Form.Item>
          </div>

          <Form.Item className="app-form-actions" style={{ marginBottom: 0 }}>
            <Space wrap>
              <Button
                type="primary"
                size="large"
                icon={<SwapOutlined />}
                loading={loadingAction === 'compute'}
                data-testid="ecdh-compute"
                onClick={() => void handleCompute()}
              >
                计算共享密钥
              </Button>
              <Button
                size="large"
                icon={<CopyOutlined />}
                disabled={!secretsMatch}
                data-testid="ecdh-copy"
                onClick={() => void handleCopy()}
              >
                复制共享密钥
              </Button>
              <Button
                size="large"
                icon={<DeleteOutlined />}
                data-testid="ecdh-clear"
                onClick={clearAll}
              >
                清空全部
              </Button>
            </Space>
          </Form.Item>

          {secretsComputed && (
            <Alert
              data-testid="ecdh-shared-secret-status"
              type={secretsMatch ? 'success' : 'error'}
              showIcon
              title={
                secretsMatch
                  ? '双方共享密钥一致：可以使用该共享密钥加密 / 解密内容'
                  : '双方共享密钥不一致：请检查双方密钥是否匹配同一算法与同一组密钥对'
              }
            />
          )}
        </Form>
      </Card>

      <Card title="2. 使用共享密钥加密 / 解密内容" className="app-card">
        {secretsMatch ? (
          <SharedSecretContent sharedSecret={ourSharedSecret} />
        ) : (
          <Alert
            type="info"
            showIcon
            title="请先完成密钥协商"
            description="生成或导入双方密钥对，计算共享密钥并确认双方结果一致后，即可在这里加密 / 解密文本和文件。"
          />
        )}
      </Card>

      <AlgorithmDirectory algorithms={ECDH_ALGORITHMS} />
    </div>
  );
}
