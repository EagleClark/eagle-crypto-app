'use client';

import React, { useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  message,
  Select,
  Tabs,
} from 'antd';
import {
  CopyOutlined,
  DeleteOutlined,
  FolderOpenOutlined,
  ImportOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import { CryptoError } from '../lib/crypto';
import {
  ENCODINGS,
  decodeBytes,
  decodeText,
  encodeBytes,
  encodeText,
  getEncoding,
} from '../lib/encoding';
import {
  HASH_ALGORITHMS,
  computeHash,
  getHashAlgorithm,
} from '../lib/encoding/hash';
import { copyToClipboard } from '../lib/platform/clipboard';
import {
  isTauriRuntime,
  pickTauriFile,
  readBrowserFile,
  saveBytes,
  type PickedFile,
} from '../lib/platform/fileIo';

const { TextArea } = Input;

const FILE_ENCODINGS = ENCODINGS.filter((encoding) => encoding.file);

function encodedFileName(sourceName: string, encodingId: string): string {
  return `${sourceName}.${encodingId === 'base64' ? 'b64' : 'hex'}`;
}

function decodedFileName(sourceName: string, encodingId: string): string {
  const suffix = `.${encodingId === 'base64' ? 'b64' : 'hex'}`;
  return sourceName.endsWith(suffix)
    ? sourceName.slice(0, -suffix.length)
    : `decoded-${sourceName}`;
}

function TextEncodingPanel() {
  const [messageApi, contextHolder] = message.useMessage();
  const [encodingId, setEncodingId] = useState('base64');
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');

  const handleEncode = () => {
    try {
      setOutputText(encodeText(encodingId, inputText));
    } catch (error) {
      messageApi.error(error instanceof CryptoError || error instanceof Error ? error.message : '编码失败');
    }
  };

  const handleDecode = () => {
    try {
      setOutputText(decodeText(encodingId, inputText));
    } catch (error) {
      messageApi.error(error instanceof CryptoError || error instanceof Error ? error.message : '解码失败');
    }
  };

  const handleCopy = async () => {
    if (outputText.length === 0) {
      messageApi.warning('暂无结果可复制');
      return;
    }

    try {
      await copyToClipboard(outputText);
      messageApi.success('结果已复制');
    } catch {
      messageApi.error('复制失败，请手动选中复制');
    }
  };

  const handleClear = () => {
    setInputText('');
    setOutputText('');
  };

  return (
    <div>
      {contextHolder}
      <Form layout="vertical">
        <Form.Item label="编码方式">
          <div data-testid="encoding-select">
            <Select
              size="large"
              style={{ width: '100%', maxWidth: 420 }}
              value={encodingId}
              onChange={(value) => {
                setEncodingId(value);
                setOutputText('');
              }}
              options={ENCODINGS.map((encoding) => ({
                value: encoding.id,
                label: encoding.name,
              }))}
            />
          </div>
          <div className="mt-2 text-sm opacity-70">{getEncoding(encodingId).description}</div>
        </Form.Item>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Form.Item label="待编码 / 解码的文本">
            <TextArea
              rows={8}
              value={inputText}
              placeholder="请输入文本..."
              data-testid="encoding-input"
              onChange={(event) => setInputText(event.currentTarget.value)}
            />
          </Form.Item>
          <Form.Item label="结果">
            <TextArea
              rows={8}
              value={outputText}
              placeholder="编码 / 解码结果在此显示..."
              data-testid="encoding-output"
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
              data-testid="encoding-encode"
              onClick={handleEncode}
            >
              编码
            </Button>
            <Button
              size="large"
              icon={<SaveOutlined />}
              data-testid="encoding-decode"
              onClick={handleDecode}
            >
              解码
            </Button>
            <Button
              size="large"
              icon={<CopyOutlined />}
              data-testid="encoding-copy"
              onClick={handleCopy}
            >
              复制结果
            </Button>
            <Button
              size="large"
              icon={<DeleteOutlined />}
              data-testid="encoding-clear"
              onClick={handleClear}
            >
              清空
            </Button>
          </div>
        </Form.Item>
      </Form>
    </div>
  );
}

function FileEncodingPanel() {
  const [messageApi, contextHolder] = message.useMessage();
  const [encodingId, setEncodingId] = useState('base64');
  const [selectedFile, setSelectedFile] = useState<PickedFile | null>(null);
  const [loading, setLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleBrowserFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];

    if (!file) {
      return;
    }

    try {
      const bytes = await readBrowserFile(file);
      setSelectedFile({ name: file.name, bytes });
    } catch {
      messageApi.error('读取文件失败，请重新选择');
    } finally {
      input.value = '';
    }
  };

  const handlePickFile = async () => {
    if (!isTauriRuntime()) {
      fileInputRef.current?.click();
      return;
    }

    try {
      const picked = await pickTauriFile();
      if (picked) {
        setSelectedFile(picked);
      }
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '选择文件失败');
    }
  };

  const runOperation = async (mode: 'encode' | 'decode') => {
    if (!selectedFile?.bytes) {
      messageApi.error('请选择文件');
      return;
    }

    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = mode === 'encode'
        ? encodeBytes(encodingId, selectedFile.bytes)
        : decodeBytes(encodingId, selectedFile.bytes);
      const suggestedName = mode === 'encode'
        ? encodedFileName(selectedFile.name, encodingId)
        : decodedFileName(selectedFile.name, encodingId);

      const savedPath = await saveBytes(result, suggestedName);

      if (savedPath) {
        messageApi.success(mode === 'encode' ? '编码并保存成功' : '解码并保存成功');
      }
    } catch (error) {
      messageApi.error(error instanceof CryptoError || error instanceof Error ? error.message : '处理文件失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      {contextHolder}
      <Form layout="vertical">
        <Form.Item label="编码方式">
          <div data-testid="encoding-file-select">
            <Select
              size="large"
              style={{ width: '100%', maxWidth: 420 }}
              value={encodingId}
              onChange={setEncodingId}
              options={FILE_ENCODINGS.map((encoding) => ({
                value: encoding.id,
                label: encoding.name,
              }))}
            />
          </div>
          <div className="mt-2 text-sm opacity-70">{getEncoding(encodingId).description}</div>
        </Form.Item>

        <Form.Item label="待处理文件">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              style={{ display: 'none' }}
              data-testid="encoding-file-input"
              onChange={handleBrowserFileChange}
            />
            <Button
              size="large"
              icon={<FolderOpenOutlined />}
              data-testid="encoding-file-pick"
              onClick={handlePickFile}
            >
              选择文件
            </Button>
            <span className="opacity-75">
              {selectedFile
                ? `${selectedFile.name}${selectedFile.bytes ? `（${selectedFile.bytes.length} 字节）` : ''}`
                : '未选择文件'}
            </span>
            {selectedFile && (
              <Button size="large" onClick={() => setSelectedFile(null)} data-testid="encoding-file-clear">
                清除
              </Button>
            )}
          </div>
        </Form.Item>

        <Form.Item style={{ marginBottom: 0 }}>
          <div className="flex flex-wrap gap-2">
            <Button
              type="primary"
              size="large"
              icon={<ImportOutlined />}
              loading={loading}
              data-testid="encoding-file-encode"
              onClick={() => void runOperation('encode')}
            >
              编码并保存
            </Button>
            <Button
              size="large"
              icon={<SaveOutlined />}
              loading={loading}
              data-testid="encoding-file-decode"
              onClick={() => void runOperation('decode')}
            >
              解码并保存
            </Button>
          </div>
        </Form.Item>
      </Form>
    </div>
  );
}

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

export default function EncodingPage() {
  return (
    <div className="app-page">
      <Alert
        type="info"
        showIcon
        title="编码 / 解码"
        description="编码只是把数据转换为另一种表示方式，不是加密，任何人都可以直接还原，因此这里不标注安全级别。本页面不再与文件加密/解密页面混用；摘要 / 哈希为不可逆摘要，也同样不标注安全级别。"
      />

      <Card className="app-card">
        <Tabs
          defaultActiveKey="text"
          items={[
            {
              key: 'text',
              label: '文本编码',
              children: <TextEncodingPanel />,
            },
            {
              key: 'file',
              label: '文件编码',
              children: <FileEncodingPanel />,
            },
            {
              key: 'hash',
              label: '摘要 / 哈希',
              children: <HashPanel />,
            },
          ]}
        />
      </Card>
    </div>
  );
}
