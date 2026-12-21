'use client';

import React, { useRef, useState } from 'react';
import { Button, Card, Form, Input, message, Progress, Tabs, Typography } from 'antd';
import {
  CopyOutlined,
  DeleteOutlined,
  FolderOpenOutlined,
  LockOutlined,
  UnlockOutlined,
} from '@ant-design/icons';
import { CryptoError } from '../lib/crypto';
import {
  decryptBytesRuntime,
  decryptFileRuntime,
  decryptTextRuntime,
  encryptBytesRuntime,
  encryptFileRuntime,
  encryptTextRuntime,
  type FileProgressInfo,
} from '../lib/crypto/runtime';
import {
  buildOutputFileName,
  isTauriRuntime,
  pickTauriFilePath,
  pickTauriSavePath,
  readBrowserFile,
  saveBytes,
  type PickedFile,
} from '../lib/platform/fileIo';
import { copyToClipboard } from '../lib/platform/clipboard';

const { TextArea } = Input;

interface SharedSecretContentProps {
  sharedSecret: string;
}

interface FileOperationProgress {
  mode: 'encrypt' | 'decrypt';
  stage: string;
  progress: number;
  processed: number;
  total: number;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;

  return `${index === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

function getFileStageLabel(stage: string, mode: 'encrypt' | 'decrypt'): string {
  switch (stage) {
    case 'read':
      return '正在读取文件…';
    case 'encrypt':
      return '正在加密（计算密钥与密文）…';
    case 'decrypt':
      return '正在解密（校验并还原数据）…';
    case 'write':
      return '正在写入文件…';
    case 'done':
      return '处理完成';
    default:
      return mode === 'encrypt' ? '正在准备加密…' : '正在准备解密…';
  }
}

export default function SharedSecretContent({ sharedSecret }: SharedSecretContentProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [plainText, setPlainText] = useState('');
  const [cipherText, setCipherText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [textLoading, setTextLoading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<PickedFile | null>(null);
  const [fileSpinning, setFileSpinning] = useState(false);
  const [fileProgress, setFileProgress] = useState<FileOperationProgress | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleTextEncrypt = async () => {
    if (plainText.length === 0) {
      messageApi.warning('请输入要加密的文本');
      return;
    }

    setTextLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = await encryptTextRuntime('aes-256-gcm', plainText, sharedSecret);
      setCipherText(result);
      setOutputText('');
      messageApi.success('加密成功');
    } catch (error) {
      messageApi.error(error instanceof CryptoError || error instanceof Error ? error.message : '加密失败');
    } finally {
      setTextLoading(false);
    }
  };

  const handleTextDecrypt = async () => {
    if (cipherText.trim().length === 0) {
      messageApi.warning('请输入要解密的密文');
      return;
    }

    setTextLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = await decryptTextRuntime('aes-256-gcm', cipherText, sharedSecret);
      setOutputText(result);
      messageApi.success('解密成功');
    } catch (error) {
      messageApi.error(error instanceof CryptoError || error instanceof Error ? error.message : '解密失败');
    } finally {
      setTextLoading(false);
    }
  };

  const handleCopyCipher = async () => {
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

  const handlePickFile = async () => {
    if (fileSpinning) {
      return;
    }

    if (!isTauriRuntime()) {
      fileInputRef.current?.click();
      return;
    }

    try {
      const picked = await pickTauriFilePath();
      if (picked) {
        setSelectedFile(picked);
      }
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '选择文件失败');
    }
  };

  const handleBrowserFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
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

  const runFileOperation = async (mode: 'encrypt' | 'decrypt') => {
    if (!selectedFile) {
      messageApi.error('请选择文件');
      return;
    }

    const suggestedName = buildOutputFileName(selectedFile.name, mode);
    let tauriOutputPath: string | null = null;

    try {
      if (isTauriRuntime() && selectedFile.path) {
        tauriOutputPath = await pickTauriSavePath(suggestedName);
        if (!tauriOutputPath) {
          return;
        }
      }

      const useDesktopFileCommand = isTauriRuntime() && Boolean(selectedFile.path) && Boolean(tauriOutputPath);
      const initialStage = useDesktopFileCommand ? 'read' : (mode === 'encrypt' ? 'encrypt' : 'decrypt');

      setFileProgress({
        mode,
        stage: initialStage,
        progress: useDesktopFileCommand ? 0 : 10,
        processed: 0,
        total: selectedFile.bytes?.length ?? 0,
      });
      setFileSpinning(true);
      await new Promise((resolve) => setTimeout(resolve, 0));

      let saved = false;

      if (useDesktopFileCommand && selectedFile.path && tauriOutputPath) {
        const handleProgress = (progress: FileProgressInfo) => {
          setFileProgress({
            mode,
            stage: progress.stage,
            progress: progress.progress,
            processed: progress.processed,
            total: progress.total,
          });
        };

        if (mode === 'encrypt') {
          await encryptFileRuntime('aes-256-gcm', sharedSecret, selectedFile.path, tauriOutputPath, handleProgress);
        } else {
          await decryptFileRuntime('aes-256-gcm', sharedSecret, selectedFile.path, tauriOutputPath, handleProgress);
        }
        saved = true;
      } else {
        if (!selectedFile.bytes) {
          throw new CryptoError('无法读取文件内容，请重新选择文件');
        }

        setFileProgress({
          mode,
          stage: mode === 'encrypt' ? 'encrypt' : 'decrypt',
          progress: 10,
          processed: 0,
          total: selectedFile.bytes.length,
        });
        await new Promise((resolve) => setTimeout(resolve, 0));

        const result = mode === 'encrypt'
          ? await encryptBytesRuntime('aes-256-gcm', selectedFile.bytes, sharedSecret)
          : await decryptBytesRuntime('aes-256-gcm', selectedFile.bytes, sharedSecret);

        setFileProgress({
          mode,
          stage: 'write',
          progress: 70,
          processed: 0,
          total: result.length,
        });
        await new Promise((resolve) => setTimeout(resolve, 0));

        const savedPath = await saveBytes(result, suggestedName);
        saved = savedPath !== null;

        if (saved) {
          setFileProgress({
            mode,
            stage: 'done',
            progress: 100,
            processed: result.length,
            total: result.length,
          });
        }
      }

      if (saved) {
        messageApi.success(mode === 'encrypt' ? '文件加密成功' : '文件解密成功');
      }
    } catch (error) {
      messageApi.error(error instanceof CryptoError || error instanceof Error ? error.message : '文件处理失败');
    } finally {
      setFileSpinning(false);
      setFileProgress(null);
    }
  };

  const progressPercent = fileProgress
    ? Math.max(0, Math.min(100, Math.round(fileProgress.progress)))
    : 0;
  const progressDetail = fileProgress
    && (fileProgress.stage === 'read' || fileProgress.stage === 'write')
    && fileProgress.total > 0
    ? `已处理 ${formatFileSize(fileProgress.processed)} / ${formatFileSize(fileProgress.total)}`
    : '';

  const textTab = (
    <Form layout="vertical">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Form.Item label="明文">
          <TextArea
            rows={6}
            value={plainText}
            placeholder="请输入要使用共享密钥加密的文本..."
            data-testid="ecdh-text-plain"
            onChange={(event) => setPlainText(event.currentTarget.value)}
          />
        </Form.Item>
        <Form.Item label="密文（加密结果 / 粘贴密文解密）">
          <TextArea
            rows={6}
            value={cipherText}
            placeholder="密文会显示在这里，也可以粘贴密文进行解密..."
            data-testid="ecdh-text-cipher"
            onChange={(event) => setCipherText(event.currentTarget.value)}
          />
        </Form.Item>
      </div>
      <Form.Item style={{ marginBottom: 12 }}>
        <div className="flex flex-wrap gap-2">
          <Button
            type="primary"
            size="large"
            icon={<LockOutlined />}
            loading={textLoading}
            data-testid="ecdh-text-encrypt"
            onClick={() => void handleTextEncrypt()}
          >
            加密文本
          </Button>
          <Button
            size="large"
            icon={<UnlockOutlined />}
            loading={textLoading}
            data-testid="ecdh-text-decrypt"
            onClick={() => void handleTextDecrypt()}
          >
            解密文本
          </Button>
          <Button
            size="large"
            icon={<CopyOutlined />}
            data-testid="ecdh-text-copy"
            onClick={() => void handleCopyCipher()}
          >
            复制密文
          </Button>
          <Button
            size="large"
            icon={<DeleteOutlined />}
            data-testid="ecdh-text-clear"
            onClick={() => {
              setPlainText('');
              setCipherText('');
              setOutputText('');
            }}
          >
            清空
          </Button>
        </div>
      </Form.Item>
      <Form.Item label="解密结果" style={{ marginBottom: 0 }}>
        <TextArea
          rows={4}
          value={outputText}
          placeholder="解密结果会显示在这里..."
          data-testid="ecdh-text-output"
          onChange={(event) => setOutputText(event.currentTarget.value)}
        />
      </Form.Item>
    </Form>
  );

  const fileTab = (
    <div>
      <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
        共享密钥一致后，任一方都可以用相同共享密钥加解密文件；请把密文与加密时使用的共享密钥通过可信渠道交给对方。
      </Typography.Paragraph>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          id="ecdh-file-input"
          data-testid="ecdh-file-input"
          style={{ display: 'none' }}
          onChange={(event) => void handleBrowserFile(event)}
        />
        <Button
          size="large"
          icon={<FolderOpenOutlined />}
          disabled={fileSpinning}
          data-testid="ecdh-file-choose"
          onClick={() => void handlePickFile()}
        >
          选择文件
        </Button>
        <Button
          size="large"
          disabled={!selectedFile || fileSpinning}
          data-testid="ecdh-file-clear"
          onClick={() => setSelectedFile(null)}
        >
          清除
        </Button>
        <span className="opacity-75">
          {selectedFile
            ? `${selectedFile.name}${selectedFile.bytes ? `（${selectedFile.bytes.length} 字节）` : ''}`
            : '未选择文件'}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="primary"
          size="large"
          icon={<LockOutlined />}
          loading={fileSpinning}
          disabled={!selectedFile}
          data-testid="ecdh-file-encrypt"
          onClick={() => void runFileOperation('encrypt')}
        >
          加密文件
        </Button>
        <Button
          size="large"
          icon={<UnlockOutlined />}
          loading={fileSpinning}
          disabled={!selectedFile}
          data-testid="ecdh-file-decrypt"
          onClick={() => void runFileOperation('decrypt')}
        >
          解密文件
        </Button>
      </div>
      {fileProgress && (
        <Card size="small" className="mt-4" data-testid="ecdh-file-progress">
          <Progress percent={progressPercent} status="active" showInfo={false} />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span data-testid="ecdh-file-progress-stage">
              {getFileStageLabel(fileProgress.stage, fileProgress.mode)}
            </span>
            <strong data-testid="ecdh-file-progress-percent">{progressPercent}%</strong>
          </div>
          {progressDetail && (
            <div className="mt-2 text-sm opacity-70" data-testid="ecdh-file-progress-bytes">
              {progressDetail}
            </div>
          )}
        </Card>
      )}
    </div>
  );

  return (
    <div>
      {contextHolder}
      <Tabs
        defaultActiveKey="text"
        items={[
          {
            key: 'text',
            label: '文本加密 / 解密',
            children: textTab,
          },
          {
            key: 'file',
            label: '文件加密 / 解密',
            children: fileTab,
          },
        ]}
      />
    </div>
  );
}
