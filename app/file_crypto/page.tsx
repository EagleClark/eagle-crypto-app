'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { InboxOutlined } from '@ant-design/icons';
import type { UploadFile, UploadProps } from 'antd';
import { Alert, Button, Card, Form, Input, message, Modal, Progress, Upload } from 'antd';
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
  decryptBytesRuntime,
  decryptFileRuntime,
  encryptBytesRuntime,
  encryptFileRuntime,
  generateEncryptionKeyPairRuntime,
  type FileProgressInfo,
} from '../lib/crypto/runtime';
import {
  buildOutputFileName,
  fileNameFromPath,
  isTauriRuntime,
  pickTauriFilePath,
  pickTauriSavePath,
  readBrowserFile,
  saveBytes,
  type PickedFile,
} from '../lib/platform/fileIo';

const { Dragger } = Upload;

const FILE_ALGORITHMS = listEncryptionAlgorithms({ fileMode: true });
const DEFAULT_ALGORITHM = 'aes-256-gcm';
const FILE_INPUT_ID = 'file-crypto-input';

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

function getProgressStageLabel(stage: string, mode: 'encrypt' | 'decrypt'): string {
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

export default function FileCrypto() {
  const [messageApi, contextHolder] = message.useMessage();
  const [algorithmId, setAlgorithmId] = useState(DEFAULT_ALGORITHM);
  const [selectedFile, setSelectedFile] = useState<PickedFile | null>(null);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [secretKey, setSecretKey] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [generating, setGenerating] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [operationProgress, setOperationProgress] = useState<FileOperationProgress | null>(null);
  const algorithm = useMemo(() => getEncryptionAlgorithmMeta(algorithmId), [algorithmId]);
  const isAsymmetric = algorithm.keyType === 'keypair';

  const applyPickedFile = useCallback((file: PickedFile) => {
    setSelectedFile(file);
    setFileList([{ uid: '-1', name: file.name, status: 'done' }]);
  }, []);

  const clearPickedFile = useCallback(() => {
    setSelectedFile(null);
    setFileList([]);
  }, []);

  const handleGenerateKeyPair = async () => {
    setGenerating(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const keyPair = await generateEncryptionKeyPairRuntime(algorithmId);
      setPublicKey(keyPair.publicKey);
      setPrivateKey(keyPair.privateKey);
      messageApi.success('密钥对已生成');
    } catch (error) {
      messageApi.error(
        error instanceof CryptoError || error instanceof Error ? error.message : '生成密钥对失败',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handlePickFile = async () => {
    if (spinning) {
      return;
    }

    if (!isTauriRuntime()) {
      document.getElementById(FILE_INPUT_ID)?.click();
      return;
    }

    try {
      const picked = await pickTauriFilePath();

      if (picked) {
        applyPickedFile(picked);
      }
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '选择文件失败');
    }
  };

  const handleBrowserFile = async (file: File) => {
    try {
      const bytes = await readBrowserFile(file);
      applyPickedFile({ name: file.name, bytes });
    } catch {
      messageApi.error('读取文件失败，请重新选择');
    }
  };

  const draggerProps: UploadProps = {
    id: FILE_INPUT_ID,
    fileList,
    showUploadList: false,
    openFileDialogOnClick: false,
    beforeUpload: (file) => {
      void handleBrowserFile(file as File);
      // 返回 false 阻止 Upload 组件发 HTTP 请求，文件内容完全在本地处理。
      return false;
    },
  };

  // 桌面端支持把文件拖入窗口，并直接记录路径，交给 Rust 处理。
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
          if (!disposed) {
            applyPickedFile({ name: fileNameFromPath(path), path });
          }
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

  const runOperation = async (mode: 'encrypt' | 'decrypt') => {
    if (!selectedFile) {
      messageApi.error('请选择文件');
      return;
    }

    if (isAsymmetric) {
      if (mode === 'encrypt' && publicKey.trim().length === 0) {
        messageApi.error('请输入公钥或证书');
        return;
      }
      if (mode === 'decrypt' && privateKey.trim().length === 0) {
        messageApi.error('请输入私钥');
        return;
      }
    } else if (algorithm.keyRequired && secretKey.length === 0) {
      messageApi.error('密钥不能为空');
      return;
    }

    const operationKey = isAsymmetric
      ? (mode === 'encrypt' ? publicKey : privateKey)
      : secretKey;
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
      const initialStage = useDesktopFileCommand
        ? 'read'
        : (mode === 'encrypt' ? 'encrypt' : 'decrypt');

      setOperationProgress({
        mode,
        stage: initialStage,
        progress: useDesktopFileCommand ? 0 : 10,
        processed: 0,
        total: selectedFile.bytes?.length ?? 0,
      });
      setSpinning(true);
      await new Promise((resolve) => setTimeout(resolve, 0));

      let saved = false;

      if (useDesktopFileCommand && selectedFile.path && tauriOutputPath) {
        // 桌面端：Rust 直接读取源文件、加解密并原子写入目标文件，并实时回传阶段进度。
        const handleProgress = (progress: FileProgressInfo) => {
          setOperationProgress({
            mode,
            stage: progress.stage,
            progress: progress.progress,
            processed: progress.processed,
            total: progress.total,
          });
        };

        if (mode === 'encrypt') {
          await encryptFileRuntime(
            algorithmId,
            operationKey,
            selectedFile.path,
            tauriOutputPath,
            handleProgress,
          );
        } else {
          await decryptFileRuntime(
            algorithmId,
            operationKey,
            selectedFile.path,
            tauriOutputPath,
            handleProgress,
          );
        }
        saved = true;
      } else {
        if (!selectedFile.bytes) {
          throw new CryptoError('无法读取文件内容，请重新选择文件');
        }

        // 浏览器预览：文件内容已经在选择时读入内存，这里给出真实的阶段进度。
        setOperationProgress({
          mode,
          stage: mode === 'encrypt' ? 'encrypt' : 'decrypt',
          progress: 10,
          processed: 0,
          total: selectedFile.bytes.length,
        });
        await new Promise((resolve) => setTimeout(resolve, 0));

        const result = mode === 'encrypt'
          ? await encryptBytesRuntime(algorithmId, selectedFile.bytes, operationKey)
          : await decryptBytesRuntime(algorithmId, selectedFile.bytes, operationKey);

        setOperationProgress({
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
          setOperationProgress({
            mode,
            stage: 'done',
            progress: 100,
            processed: result.length,
            total: result.length,
          });
        }
      }

      if (saved) {
        messageApi.success(
          mode === 'encrypt'
            ? `加密成功，请妥善保管密钥（${algorithm.name}）`
            : '解密成功',
        );

        if (!isAsymmetric) {
          setSecretKey('');
        }
      }
    } catch (error) {
      messageApi.error(
        error instanceof CryptoError || error instanceof Error
          ? error.message
          : (mode === 'encrypt' ? '加密失败' : '解密失败'),
      );
    } finally {
      setSpinning(false);
      setOperationProgress(null);
    }
  };

  const progressPercent = operationProgress
    ? Math.max(0, Math.min(100, Math.round(operationProgress.progress)))
    : 0;
  const progressStageText = operationProgress
    ? getProgressStageLabel(operationProgress.stage, operationProgress.mode)
    : '';
  const progressDetail = operationProgress
    && (operationProgress.stage === 'read' || operationProgress.stage === 'write')
    && operationProgress.total > 0
    ? `已处理 ${formatFileSize(operationProgress.processed)} / ${formatFileSize(operationProgress.total)}`
    : '';

  return (
    <div className="app-page">
      {contextHolder}
      <Alert
        type="info"
        showIcon
        title="文件加密 / 解密"
        description="点击或拖拽文件到下方区域，选择算法并输入口令 / 密钥即可加密或解密。桌面端由 Rust 直接处理文件内容；Base64、Hex 等编码功能已移至「编码」页面。"
      />

      <Modal
        open={operationProgress !== null}
        title={operationProgress?.mode === 'encrypt' ? '正在加密文件' : '正在解密文件'}
        footer={null}
        closable={false}
        mask={{ closable: false }}
        keyboard={false}
        centered
        destroyOnHidden
        width={460}
      >
        {operationProgress && (
          <div data-testid="file-crypto-progress">
            <Progress percent={progressPercent} status="active" showInfo={false} />
            <div className="mt-3 flex items-center justify-between gap-3">
              <span data-testid="file-crypto-progress-stage">{progressStageText}</span>
              <strong data-testid="file-crypto-progress-percent">{progressPercent}%</strong>
            </div>
            {progressDetail && (
              <div
                className="mt-2 text-sm opacity-70"
                data-testid="file-crypto-progress-bytes"
              >
                {progressDetail}
              </div>
            )}
          </div>
        )}
      </Modal>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <Card title="选择文件并处理" className="app-card">
          <Form layout="vertical">
            <Form.Item label="加解密算法">
              <AlgorithmSelect
                algorithms={FILE_ALGORITHMS}
                value={algorithmId}
                onChange={setAlgorithmId}
                testId="file-algorithm-select"
              />
            </Form.Item>

            {!isAsymmetric && (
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
                  data-testid="file-crypto-key"
                  onChange={(event) => setSecretKey(event.currentTarget.value)}
                />
              </Form.Item>
            )}

            {isAsymmetric && (
              <AsymmetricKeyFields
                algorithm={algorithm}
                publicKey={publicKey}
                privateKey={privateKey}
                onPublicKeyChange={setPublicKey}
                onPrivateKeyChange={setPrivateKey}
                onGenerateKeyPair={() => void handleGenerateKeyPair()}
                generating={generating}
                testIdPrefix="file-crypto"
              />
            )}

            <Form.Item label="待处理文件">
              <div
                className="h-44"
                onClick={handlePickFile}
                data-testid="file-drop-zone"
              >
                <Dragger {...draggerProps}>
                  <p className="ant-upload-drag-icon">
                    <InboxOutlined />
                  </p>
                  <p className="ant-upload-text">
                    点击此区域或者拖拽文件到窗口以进行文件加密 / 解密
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
                      ? `${selectedFile.name}${
                        selectedFile.bytes
                          ? `（${selectedFile.bytes.length} 字节）`
                          : '（桌面端由 Rust 直接读写）'
                      }`
                      : ''
                  }
                  data-testid="selected-file-name"
                />
                <Button
                  size="large"
                  disabled={!selectedFile || spinning}
                  data-testid="file-crypto-clear"
                  onClick={clearPickedFile}
                >
                  清除
                </Button>
              </div>
            </Form.Item>

            <Form.Item style={{ marginBottom: 0 }}>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="primary"
                  size="large"
                  className="min-w-32"
                  loading={spinning}
                  data-testid="file-crypto-encrypt"
                  onClick={() => void runOperation('encrypt')}
                >
                  加密
                </Button>
                <Button
                  size="large"
                  className="min-w-32"
                  loading={spinning}
                  data-testid="file-crypto-decrypt"
                  onClick={() => void runOperation('decrypt')}
                >
                  解密
                </Button>
              </div>
            </Form.Item>
          </Form>
        </Card>

        <div className="space-y-4">
          <Card title="算法安全性" className="app-card">
            <AlgorithmSecurityAlert algorithm={algorithm} />
          </Card>
        </div>
      </div>

      <AlgorithmDirectory algorithms={FILE_ALGORITHMS} />
    </div>
  );
}
