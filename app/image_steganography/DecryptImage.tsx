'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useImage, FileType } from './useImage';
import {
  Alert,
  Button,
  Form,
  Image,
  Input,
  message,
  Typography,
  Upload,
  UploadFile,
  UploadProps,
} from 'antd';
import { CopyOutlined, SaveOutlined, UploadOutlined } from '@ant-design/icons';
import styles from './Styles.module.scss';
import { decryptWithLSB } from './lsbUtils';
import { decodeImagePayload } from './payload';
import { decryptImagePayload } from './payloadCrypto';
import { canvasToPngBytes } from '../lib/platform/canvas';
import { saveBytes } from '../lib/platform/fileIo';
import { copyToClipboard } from '../lib/platform/clipboard';
import { bytesToUtf8 } from '../lib/crypto/bytes';

const { TextArea } = Input;

interface DecodedResult {
  format: 'v3' | 'v2' | 'legacy';
  type: 'text' | 'image' | 'file';
  name: string;
  mime: string;
  bytes: Uint8Array;
  encrypted: boolean;
  previewUrl?: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let index = 0;

  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }

  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

function safeFileName(name: string, fallback: string): string {
  const baseName = name.split(/[\\/]/).pop()?.trim();
  return baseName || fallback;
}

function createPreviewUrl(bytes: Uint8Array, mime: string): string | undefined {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return undefined;
  }

  return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime || 'application/octet-stream' }));
}

export default function DecryptImage() {
  const originCanvas = useRef<HTMLCanvasElement>(null);
  const [, loadOriginImage, , resetOriginImage] = useImage(originCanvas);
  const [originSrc, setOriginSrc] = useState('');
  const [originFileList, setOriginFileList] = useState<UploadFile[]>([]);
  const [originReady, setOriginReady] = useState(false);
  const [password, setPassword] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState('');
  const [loading, setLoading] = useState(false);
  const [saveLoading, setSaveLoading] = useState(false);
  const [result, setResult] = useState<DecodedResult | null>(null);
  const [messageApi, contextHolder] = message.useMessage();

  useEffect(() => {
    return () => {
      if (result?.previewUrl) {
        URL.revokeObjectURL(result.previewUrl);
      }
    };
  }, [result?.previewUrl]);

  const textResult = useMemo(() => {
    if (!result || result.type !== 'text') {
      return '';
    }

    try {
      return bytesToUtf8(result.bytes);
    } catch {
      return new TextDecoder().decode(result.bytes);
    }
  }, [result]);

  const handlePreview = (file: UploadFile) => {
    if (!file.url && !file.preview) {
      file.preview = originSrc;
    }

    setPreviewImage(file.url || (file.preview as string));
    setPreviewOpen(true);
  };

  const handleOriginChange: UploadProps['onChange'] = async ({ fileList: newFileList }) => {
    setOriginFileList(newFileList);
    setResult(null);

    if (newFileList.length === 0) {
      setOriginReady(false);
      setOriginSrc('');
      resetOriginImage();
      return;
    }

    const file = newFileList[0].originFileObj as FileType | undefined;
    if (!file) {
      return;
    }

    setOriginReady(false);
    try {
      const base64Url = await loadOriginImage(file);
      setOriginSrc(base64Url);
      setOriginReady(true);
    } catch (error) {
      setOriginFileList([]);
      messageApi.error(error instanceof Error ? error.message : '读取图片失败');
    }
  };

  const handleDecrypt = async () => {
    if (!originCanvas.current || !originReady) {
      messageApi.error('请先导入要解析的图片');
      return;
    }

    const context = originCanvas.current.getContext('2d');
    if (!context) {
      messageApi.error('当前环境不支持 Canvas 2D');
      return;
    }

    const originImageData = context.getImageData(
      0,
      0,
      originCanvas.current.width,
      originCanvas.current.height,
    );

    setResult(null);
    setLoading(true);

    try {
      const lsb = decryptWithLSB(originImageData);

      if (lsb.format === 'v3' && lsb.payload) {
        let containerBytes = lsb.payload.data;

        if (lsb.payload.encrypted) {
          if (password.length === 0) {
            messageApi.error('该图片隐藏内容已加密，请输入口令后再解析');
            return;
          }

          containerBytes = await decryptImagePayload(lsb.payload.data, password);
        }

        const payload = decodeImagePayload(containerBytes);

        if (!payload) {
          messageApi.error('隐藏内容格式无效或已损坏');
          return;
        }

        setResult({
          format: 'v3',
          type: payload.type,
          name: payload.name,
          mime: payload.mime,
          bytes: payload.data,
          encrypted: lsb.payload.encrypted,
          previewUrl: payload.type === 'image' ? createPreviewUrl(payload.data, payload.mime) : undefined,
        });
        messageApi.success('解析成功！');
        return;
      }

      if ((lsb.format === 'v2' || lsb.format === 'legacy') && lsb.resImageData) {
        const canvas = document.createElement('canvas');
        canvas.width = lsb.widthPixels;
        canvas.height = lsb.heightPixels;
        const renderContext = canvas.getContext('2d');

        if (!renderContext) {
          throw new Error('当前环境不支持 Canvas 2D');
        }

        renderContext.putImageData(
          new ImageData(new Uint8ClampedArray(lsb.resImageData.data), lsb.widthPixels, lsb.heightPixels),
          0,
          0,
        );

        const pngBytes = await canvasToPngBytes(canvas);
        setResult({
          format: lsb.format,
          type: 'image',
          name: 'image.png',
          mime: 'image/png',
          bytes: pngBytes,
          encrypted: false,
          previewUrl: createPreviewUrl(pngBytes, 'image/png'),
        });
        messageApi.success('解析成功！');
        return;
      }

      messageApi.error('图片不含有隐写内容或解析失败！');
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '解析失败');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!result) {
      messageApi.error('没有可保存的解析结果');
      return;
    }

    setSaveLoading(true);

    try {
      const fallbackName = result.type === 'image'
        ? 'decrypted-image.png'
        : result.type === 'text'
          ? 'decoded-text.txt'
          : 'decoded-file.bin';
      const savedPath = await saveBytes(
        result.bytes,
        safeFileName(result.name, fallbackName),
        result.type === 'image'
          ? [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }]
          : undefined,
      );

      if (savedPath) {
        messageApi.success('保存成功！');
      }
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '保存失败');
    } finally {
      setSaveLoading(false);
    }
  };

  const handleCopyText = async () => {
    if (result?.type !== 'text') {
      return;
    }

    try {
      await copyToClipboard(textResult);
      messageApi.success('文本已复制');
    } catch {
      messageApi.error('复制失败，请手动选中复制');
    }
  };

  const formatLabel = result?.format === 'v3'
    ? '新版'
    : result?.format === 'v2'
      ? '旧版图片格式'
      : '旧版 RGBA 格式';
  const typeLabel = result?.type === 'text'
    ? '文本'
    : result?.type === 'image'
      ? '图片'
      : '文件';

  return (
    <div className={styles['upload-image']}>
      {contextHolder}
      <div className="app-stack">
        <Alert
          title="图片反隐写"
          description="导入由本工具生成的隐写图片后点击“解析图片”。隐藏内容可能是图片、文本或任意文件；如果内容已加密，需要输入对应口令。经过压缩或重新保存的图片可能无法解析。"
          type="info"
          showIcon
        />
        <Form layout="vertical">
          <Form.Item label="要解析的图片">
            <Upload
              id="stego-image-input"
              listType="picture"
              fileList={originFileList}
              onPreview={handlePreview}
              accept="image/*"
              maxCount={1}
              beforeUpload={() => false}
              onChange={handleOriginChange}
            >
              <Button
                type="primary"
                size="large"
                block
                icon={<UploadOutlined />}
                disabled={originFileList.length > 0}
              >
                导入要解析的图片
              </Button>
            </Upload>
          </Form.Item>

          <Form.Item label="加密口令（可选）">
            <Input.Password
              size="large"
              value={password}
              placeholder="隐藏内容已加密时需要填写"
              autoComplete="off"
              data-testid="decrypt-password"
              onChange={(event) => setPassword(event.currentTarget.value)}
            />
          </Form.Item>

          <Form.Item className="app-form-actions">
            <Button
              type="primary"
              size="large"
              block
              icon={<SaveOutlined />}
              loading={loading}
              disabled={!originReady || loading}
              data-testid="decrypt-stego-button"
              onClick={() => void handleDecrypt()}
            >
              解析图片
            </Button>
          </Form.Item>

          {result && (
            <Form.Item label="解析结果">
              <div className="app-stack">
                <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                  格式：{formatLabel} · 类型：{typeLabel} · {result.encrypted ? '已加密' : '未加密'} · 文件名：{result.name} · 大小：{formatBytes(result.bytes.length)}
                </Typography.Paragraph>

                {result.type === 'image' && result.previewUrl && (
                  <Image
                    src={result.previewUrl}
                    alt="解析出的图片"
                    style={{ maxHeight: 280, objectFit: 'contain' }}
                    data-testid="decrypted-image-preview"
                  />
                )}

                {result.type === 'text' && (
                  <TextArea
                    readOnly
                    rows={6}
                    value={textResult}
                    data-testid="decrypted-text-output"
                  />
                )}

                {result.type === 'file' && (
                  <Alert
                    type="success"
                    showIcon
                    data-testid="decrypted-file-result"
                    title={result.name}
                    description={`文件大小：${formatBytes(result.bytes.length)}`}
                  />
                )}

                <div className="flex flex-wrap gap-2">
                  {result.type === 'text' && (
                    <Button
                      size="large"
                      icon={<CopyOutlined />}
                      data-testid="copy-decrypted-text"
                      onClick={() => void handleCopyText()}
                    >
                      复制文本
                    </Button>
                  )}
                  <Button
                    type="primary"
                    size="large"
                    icon={<SaveOutlined />}
                    loading={saveLoading}
                    data-testid="save-decrypted-button"
                    onClick={() => void handleSave()}
                  >
                    {result.type === 'image' ? '保存图片' : result.type === 'text' ? '保存文本' : '保存文件'}
                  </Button>
                </div>
              </div>
            </Form.Item>
          )}
        </Form>
      </div>

      {previewImage && (
        <Image
          alt=""
          wrapperStyle={{ display: 'none' }}
          preview={{
            visible: previewOpen,
            onVisibleChange: (visible) => setPreviewOpen(visible),
            afterOpenChange: (visible) => !visible && setPreviewImage(''),
          }}
          src={previewImage}
        />
      )}
      <canvas ref={originCanvas} style={{ display: 'none' }} />
    </div>
  );
}
