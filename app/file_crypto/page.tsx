'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { InboxOutlined } from '@ant-design/icons';
import type { UploadFile, UploadProps } from 'antd';
import { Alert, Button, Form, Input, message, Spin, Upload } from 'antd';
import AlgorithmDirectory from '../components/AlgorithmDirectory';
import AlgorithmSecurityAlert from '../components/AlgorithmSecurityAlert';
import AlgorithmSelect from '../components/AlgorithmSelect';
import {
  CryptoError,
  decryptBytes,
  encryptBytes,
  getAlgorithmMeta,
  listAlgorithmMeta,
} from '../lib/crypto';
import {
  buildOutputFileName,
  fileNameFromPath,
  isTauriRuntime,
  pickTauriFile,
  readBrowserFile,
  readTauriFile,
  saveBytes,
  type PickedFile,
} from '../lib/platform/fileIo';

const { Dragger } = Upload;

const FILE_ALGORITHMS = listAlgorithmMeta({ fileMode: true });
const DEFAULT_ALGORITHM = 'aes-256-gcm';
const FILE_INPUT_ID = 'file-crypto-input';

export default function FileCrypto() {
  const [messageApi, contextHolder] = message.useMessage();
  const [algorithmId, setAlgorithmId] = useState(DEFAULT_ALGORITHM);
  const [selectedFile, setSelectedFile] = useState<PickedFile | null>(null);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [secretKey, setSecretKey] = useState('');
  const [spinning, setSpinning] = useState(false);
  const algorithm = useMemo(() => getAlgorithmMeta(algorithmId), [algorithmId]);

  const applyPickedFile = useCallback((file: PickedFile) => {
    setSelectedFile(file);
    setFileList([{ uid: '-1', name: file.name, status: 'done' }]);
  }, []);

  const clearPickedFile = useCallback(() => {
    setSelectedFile(null);
    setFileList([]);
  }, []);

  const handlePickFile = async () => {
    if (spinning) {
      return;
    }

    if (!isTauriRuntime()) {
      // 浏览器预览 / E2E：触发 Upload 内部的隐藏文件输入框。
      document.getElementById(FILE_INPUT_ID)?.click();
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

  // 桌面端支持把文件拖入窗口。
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

          readTauriFile(path)
            .then((bytes) => {
              if (!disposed) {
                applyPickedFile({ name: fileNameFromPath(path), bytes });
              }
            })
            .catch((error: unknown) => {
              if (!disposed) {
                messageApi.error(error instanceof Error ? error.message : '读取拖入文件失败');
              }
            });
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
  }, [applyPickedFile, messageApi]);

  const runOperation = async (mode: 'encrypt' | 'decrypt') => {
    if (!selectedFile) {
      messageApi.error('请选择文件');
      return;
    }

    if (algorithm.keyRequired && secretKey.length === 0) {
      messageApi.error('密钥不能为空');
      return;
    }

    setSpinning(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const result = mode === 'encrypt'
        ? encryptBytes(algorithmId, selectedFile.bytes, secretKey)
        : decryptBytes(algorithmId, selectedFile.bytes, secretKey);

      const savedPath = await saveBytes(result, buildOutputFileName(selectedFile.name, mode));

      if (savedPath) {
        messageApi.success(
          mode === 'encrypt'
            ? `加密成功，请妥善保管密钥（${algorithm.name}）`
            : '解密成功',
        );
        setSecretKey('');
      }
    } catch (error) {
      messageApi.error(
        error instanceof CryptoError || error instanceof Error
          ? error.message
          : (mode === 'encrypt' ? '加密失败' : '解密失败'),
      );
    } finally {
      setSpinning(false);
    }
  };

  return (
    <div>
      {contextHolder}
      <Spin spinning={spinning} fullscreen description="文件处理中......" />
      <div className="max-w-4xl space-y-4">
        <Alert
          type="info"
          showIcon
          title="文件加解密"
          description="点击或拖拽文件到下方区域，选择算法并输入口令即可加密 / 解密。标记为「安全」的算法带完整性校验；「不安全」的算法仅用于教学或兼容旧文件。"
        />

        <Form layout="vertical">
          <Form.Item label="加解密算法">
            <AlgorithmSelect
              algorithms={FILE_ALGORITHMS}
              value={algorithmId}
              onChange={setAlgorithmId}
              testId="file-algorithm-select"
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
              data-testid="file-crypto-key"
              onChange={(event) => setSecretKey(event.currentTarget.value)}
            />
          </Form.Item>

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
                value={selectedFile ? `${selectedFile.name}（${selectedFile.bytes.length} 字节）` : ''}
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

          <Form.Item>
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

        <AlgorithmDirectory algorithms={FILE_ALGORITHMS} />
      </div>
    </div>
  );
}
