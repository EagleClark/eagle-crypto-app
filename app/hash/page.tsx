'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Form, Input, message, Tabs, Upload } from 'antd';
import type { UploadFile, UploadProps } from 'antd';
import {
  CopyOutlined,
  DeleteOutlined,
  ImportOutlined,
  InboxOutlined,
} from '@ant-design/icons';
import AlgorithmDirectory from '../components/AlgorithmDirectory';
import AlgorithmSecurityAlert from '../components/AlgorithmSecurityAlert';
import AlgorithmSelect from '../components/AlgorithmSelect';
import { CryptoError } from '../lib/crypto';
import {
  HASH_ALGORITHMS,
  computeHash,
  computeHashBytes,
  getHashAlgorithm,
} from '../lib/encoding/hash';
import { copyToClipboard } from '../lib/platform/clipboard';
import {
  fileNameFromPath,
  isTauriRuntime,
  pickTauriFile,
  readBrowserFile,
  readTauriFile,
  type PickedFile,
} from '../lib/platform/fileIo';

const { TextArea } = Input;
const { Dragger } = Upload;
const HASH_FILE_INPUT_ID = 'hash-file-input';

interface HashPanelProps {
  hashId: string;
}

function TextHashPanel({ hashId }: HashPanelProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [inputText, setInputText] = useState('');
  const [result, setResult] = useState<{ hashId: string; value: string } | null>(null);
  const outputText = result?.hashId === hashId ? result.value : '';

  const handleCompute = () => {
    try {
      setResult({ hashId, value: computeHash(hashId, inputText) });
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
              onChange={(event) => setResult({ hashId, value: event.currentTarget.value })}
            />
          </Form.Item>
        </div>

        <Form.Item className="app-form-actions">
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
                setResult(null);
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

function FileHashPanel({ hashId }: HashPanelProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [selectedFile, setSelectedFile] = useState<PickedFile | null>(null);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ hashId: string; value: string } | null>(null);
  const algorithm = getHashAlgorithm(hashId);
  const outputText = result?.hashId === hashId ? result.value : '';

  const applyPickedFile = useCallback((file: PickedFile) => {
    setSelectedFile(file);
    setResult(null);
    setFileList([{ uid: '-1', name: file.name, status: 'done' }]);
  }, []);

  const clearPickedFile = useCallback(() => {
    setSelectedFile(null);
    setFileList([]);
    setResult(null);
  }, []);

  const handleBrowserFile = async (file: File) => {
    try {
      const bytes = await readBrowserFile(file);
      applyPickedFile({ name: file.name, bytes });
    } catch {
      messageApi.error('读取文件失败，请重新选择');
    }
  };

  const handlePickFile = async () => {
    if (loading) {
      return;
    }

    if (!isTauriRuntime()) {
      document.getElementById(HASH_FILE_INPUT_ID)?.click();
      return;
    }

    try {
      const picked = await pickTauriFile();
      if (picked) {
        applyPickedFile(picked);
      }
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '选择文件失败');
    }
  };

  const draggerProps: UploadProps = {
    id: HASH_FILE_INPUT_ID,
    fileList,
    showUploadList: false,
    openFileDialogOnClick: false,
    beforeUpload: (file) => {
      void handleBrowserFile(file as File);
      return false;
    },
  };

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }

    let unlisten: (() => void) | undefined;
    let disposed = false;

    const register = async () => {
      try {
        const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
        const stop = await getCurrentWebviewWindow().onDragDropEvent((event) => {
          if (event.payload.type !== 'drop' || event.payload.paths.length === 0) {
            return;
          }

          const path = event.payload.paths[0];
          void readTauriFile(path)
            .then((bytes) => {
              if (!disposed) {
                applyPickedFile({ name: fileNameFromPath(path), bytes });
              }
            })
            .catch(() => {});
        });

        if (disposed) {
          stop();
        } else {
          unlisten = stop;
        }
      } catch {
        // 窗口拖拽事件不可用时不影响点击选择文件。
      }
    };

    void register();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [applyPickedFile]);

  const handleCompute = async () => {
    if (!selectedFile?.bytes) {
      messageApi.error('请选择文件');
      return;
    }

    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      setResult({ hashId, value: computeHashBytes(hashId, selectedFile.bytes) });
    } catch (error) {
      messageApi.error(error instanceof CryptoError || error instanceof Error ? error.message : '计算摘要失败');
    } finally {
      setLoading(false);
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
        <Form.Item label="待处理文件">
          <div className="h-44" onClick={() => void handlePickFile()} data-testid="hash-file-drop-zone">
            <Dragger {...draggerProps}>
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">
                点击此区域或者拖拽文件到窗口以计算文件摘要
              </p>
              <p className="ant-upload-hint">
                支持任意文件 · 当前算法：{algorithm.name}
              </p>
            </Dragger>
          </div>
        </Form.Item>

        <Form.Item label="已选择的文件">
          <div className="flex gap-2">
            <Input
              readOnly
              placeholder="请选择文件"
              size="large"
              value={
                selectedFile
                  ? `${selectedFile.name}${selectedFile.bytes ? `（${selectedFile.bytes.length} 字节）` : ''}`
                  : ''
              }
              data-testid="hash-selected-file-name"
            />
            <Button
              size="large"
              disabled={!selectedFile || loading}
              data-testid="hash-file-clear"
              onClick={clearPickedFile}
            >
              清除
            </Button>
          </div>
        </Form.Item>

        <Form.Item className="app-form-actions">
          <div className="flex flex-wrap gap-2">
            <Button
              type="primary"
              size="large"
              icon={<ImportOutlined />}
              loading={loading}
              data-testid="hash-file-compute"
              onClick={() => void handleCompute()}
            >
              计算摘要
            </Button>
            <Button
              size="large"
              icon={<CopyOutlined />}
              data-testid="hash-file-copy"
              onClick={() => void handleCopy()}
            >
              复制摘要
            </Button>
          </div>
        </Form.Item>

        <Form.Item label="摘要结果（十六进制）" style={{ marginBottom: 0 }}>
          <TextArea
            rows={4}
            readOnly
            value={outputText}
            placeholder="选择文件后点击“计算摘要”..."
            data-testid="hash-file-output"
          />
        </Form.Item>
      </Form>
    </div>
  );
}

export default function HashPage() {
  const [hashId, setHashId] = useState('sha256');
  const algorithm = getHashAlgorithm(hashId);

  return (
    <div className="app-page">
      <Alert
        type="info"
        showIcon
        title="摘要 / 哈希（指纹）"
        description="摘要用于校验数据是否发生变化，结果不可逆、不能还原原文，也不是加密。"
      />

      <Card title="算法与安全说明" className="app-card">
        <Form layout="vertical">
          <Form.Item label="摘要算法" style={{ marginBottom: 12 }}>
            <AlgorithmSelect
              algorithms={HASH_ALGORITHMS}
              value={hashId}
              onChange={setHashId}
              testId="hash-select"
            />
          </Form.Item>
          <AlgorithmSecurityAlert algorithm={algorithm} />
        </Form>
      </Card>

      <Card className="app-card">
        <Tabs
          defaultActiveKey="text"
          items={[
            {
              key: 'text',
              label: '文本摘要',
              children: <TextHashPanel hashId={hashId} />,
            },
            {
              key: 'file',
              label: '文件摘要',
              children: <FileHashPanel hashId={hashId} />,
            },
          ]}
        />
      </Card>

      <AlgorithmDirectory algorithms={HASH_ALGORITHMS} />
    </div>
  );
}
