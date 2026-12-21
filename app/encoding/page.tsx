'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  message,
  Select,
  Tabs,
  Upload,
} from 'antd';
import type { UploadFile, UploadProps } from 'antd';
import {
  CopyOutlined,
  DeleteOutlined,
  ImportOutlined,
  InboxOutlined,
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
import { copyToClipboard } from '../lib/platform/clipboard';
import {
  fileNameFromPath,
  isTauriRuntime,
  pickTauriFile,
  readBrowserFile,
  readTauriFile,
  saveBytes,
  type PickedFile,
} from '../lib/platform/fileIo';

const { TextArea } = Input;
const { Dragger } = Upload;
const FILE_ENCODING_INPUT_ID = 'encoding-file-input';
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

        <Form.Item className="app-form-actions" style={{ marginBottom: 0 }}>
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
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [loading, setLoading] = useState(false);

  const applyPickedFile = useCallback((file: PickedFile) => {
    setSelectedFile(file);
    setFileList([{ uid: '-1', name: file.name, status: 'done' }]);
  }, []);

  const clearPickedFile = useCallback(() => {
    setSelectedFile(null);
    setFileList([]);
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
      document.getElementById(FILE_ENCODING_INPUT_ID)?.click();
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
    id: FILE_ENCODING_INPUT_ID,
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
          <div className="h-44" onClick={() => void handlePickFile()} data-testid="encoding-file-drop-zone">
            <Dragger {...draggerProps}>
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">
                点击此区域或者拖拽文件到窗口以进行文件编码 / 解码
              </p>
              <p className="ant-upload-hint">
                支持任意文件 · 当前编码：{getEncoding(encodingId).name}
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
              data-testid="encoding-selected-file-name"
            />
            <Button
              size="large"
              disabled={!selectedFile || loading}
              data-testid="encoding-file-clear"
              onClick={clearPickedFile}
            >
              清除
            </Button>
          </div>
        </Form.Item>

        <Form.Item className="app-form-actions" style={{ marginBottom: 0 }}>
          <div className="flex flex-wrap gap-2">
            <Button
              type="primary"
              size="large"
              className="min-w-32"
              icon={<ImportOutlined />}
              loading={loading}
              data-testid="encoding-file-encode"
              onClick={() => void runOperation('encode')}
            >
              编码并保存
            </Button>
            <Button
              size="large"
              className="min-w-32"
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

export default function EncodingPage() {
  return (
    <div className="app-page">
      <Alert
        type="info"
        showIcon
        title="编码 / 解码"
        description="编码是把数据转换为另一种可逆表示方式，解码后可以还原原文；它不是加密，请勿用于保护敏感数据。解码前请确认输入内容与所选编码方式一致。"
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
          ]}
        />
      </Card>
    </div>
  );
}
