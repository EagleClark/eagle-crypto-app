'use client'

import React, { useMemo, useRef, useState } from 'react';
import { useImage, FileType } from './useImage';
import {
  Alert,
  Button,
  Form,
  Image,
  Input,
  message,
  Progress,
  Segmented,
  Switch,
  Typography,
  Upload,
  UploadFile,
  UploadProps,
} from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import styles from './Styles.module.scss';
import { embedPayloadWithLSB, getLsbPayloadCapacityBytes } from './lsbUtils';
import {
  encodeImagePayload,
  getEncryptedImagePayloadSize,
  getImagePayloadSize,
  type ImagePayload,
  type ImagePayloadType,
} from './payload';
import { encryptImagePayload } from './payloadCrypto';
import { canvasToPngBytes } from '../lib/platform/canvas';
import { readBrowserFile, saveBytes } from '../lib/platform/fileIo';
import { utf8ToBytes } from '../lib/crypto/bytes';

const { TextArea } = Input;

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

interface SecretImageData {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

interface SecretFileData {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

export default function EncryptImage() {
  const originCanvas = useRef<HTMLCanvasElement>(null);
  const secretCanvas = useRef<HTMLCanvasElement>(null);
  const [, loadOriginImage, , resetOriginImage] = useImage(originCanvas);
  const [, loadSecretImage, , resetSecretImage] = useImage(secretCanvas);
  const [contentType, setContentType] = useState<ImagePayloadType>('image');
  const [originFileList, setOriginFileList] = useState<UploadFile[]>([]);
  const [secretImageFileList, setSecretImageFileList] = useState<UploadFile[]>([]);
  const [secretFileList, setSecretFileList] = useState<UploadFile[]>([]);
  const [originReady, setOriginReady] = useState(false);
  const [secretImageReady, setSecretImageReady] = useState(false);
  const [originSrc, setOriginSrc] = useState('');
  const [secretImageSrc, setSecretImageSrc] = useState('');
  const [secretText, setSecretText] = useState('');
  const [secretImageData, setSecretImageData] = useState<SecretImageData | null>(null);
  const [secretFileData, setSecretFileData] = useState<SecretFileData | null>(null);
  const [carrierInfo, setCarrierInfo] = useState<{ width: number; height: number; capacityBytes: number } | null>(null);
  const [encryptionEnabled, setEncryptionEnabled] = useState(false);
  const [password, setPassword] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState('');
  const [loading, setLoading] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();

  const handlePreview = (isOrigin: boolean) => (file: UploadFile) => {
    if (!file.url && !file.preview) {
      file.preview = isOrigin ? originSrc : secretImageSrc;
    }

    setPreviewImage(file.url || (file.preview as string));
    setPreviewOpen(true);
  };

  const handleOriginChange: UploadProps['onChange'] = async ({ fileList: newFileList }) => {
    setOriginFileList(newFileList);

    if (newFileList.length === 0) {
      setOriginReady(false);
      setOriginSrc('');
      setCarrierInfo(null);
      resetOriginImage();
      return;
    }

    const file = newFileList[0].originFileObj as FileType | undefined;
    if (!file) {
      return;
    }

    setOriginReady(false);
    setCarrierInfo(null);
    try {
      const base64Url = await loadOriginImage(file);
      const canvas = originCanvas.current;
      setOriginSrc(base64Url);
      setCarrierInfo(canvas ? {
        width: canvas.width,
        height: canvas.height,
        capacityBytes: getLsbPayloadCapacityBytes(canvas.width * canvas.height),
      } : null);
      setOriginReady(true);
    } catch (error) {
      setOriginFileList([]);
      messageApi.error(error instanceof Error ? error.message : '读取载体图片失败');
    }
  };

  const handleSecretImageChange: UploadProps['onChange'] = async ({ fileList: newFileList }) => {
    setSecretImageFileList(newFileList);

    if (newFileList.length === 0) {
      setSecretImageReady(false);
      setSecretImageSrc('');
      setSecretImageData(null);
      resetSecretImage();
      return;
    }

    const file = newFileList[0].originFileObj as FileType | undefined;
    if (!file) {
      return;
    }

    setSecretImageReady(false);
    setSecretImageData(null);
    try {
      const base64Url = await loadSecretImage(file);
      const bytes = await readBrowserFile(file);
      setSecretImageSrc(base64Url);
      setSecretImageData({ name: file.name, mime: file.type || 'image/png', bytes });
      setSecretImageReady(true);
    } catch (error) {
      setSecretImageFileList([]);
      messageApi.error(error instanceof Error ? error.message : '读取隐藏图片失败');
    }
  };

  const handleSecretFileChange: UploadProps['onChange'] = async ({ fileList: newFileList }) => {
    setSecretFileList(newFileList);

    if (newFileList.length === 0) {
      setSecretFileData(null);
      return;
    }

    const file = newFileList[0].originFileObj as FileType | undefined;
    if (!file) {
      return;
    }

    setSecretFileData(null);
    try {
      const bytes = await readBrowserFile(file);
      setSecretFileData({
        name: file.name,
        mime: file.type || 'application/octet-stream',
        bytes,
      });
    } catch {
      setSecretFileList([]);
      messageApi.error('读取隐藏文件失败，请重新选择');
    }
  };

  const currentPayload = useMemo<ImagePayload | null>(() => {
    if (contentType === 'image') {
      if (!secretImageReady || !secretImageData) {
        return null;
      }

      return {
        type: 'image',
        name: secretImageData.name,
        mime: secretImageData.mime,
        data: secretImageData.bytes,
      };
    }

    if (contentType === 'text') {
      if (secretText.length === 0) {
        return null;
      }

      return {
        type: 'text',
        name: 'hidden-text.txt',
        mime: 'text/plain;charset=utf-8',
        data: utf8ToBytes(secretText),
      };
    }

    if (!secretFileData) {
      return null;
    }

    return {
      type: 'file',
      name: secretFileData.name,
      mime: secretFileData.mime,
      data: secretFileData.bytes,
    };
  }, [contentType, secretFileData, secretImageData, secretImageReady, secretText]);

  const payloadSize = useMemo(() => {
    if (!currentPayload) {
      return null;
    }

    return getImagePayloadSize(currentPayload.name, currentPayload.mime, currentPayload.data.length);
  }, [currentPayload]);

  const requiredBytes = payloadSize === null
    ? null
    : encryptionEnabled
      ? getEncryptedImagePayloadSize(payloadSize)
      : payloadSize;
  const capacityBytes = carrierInfo?.capacityBytes ?? null;
  const fits = requiredBytes !== null && capacityBytes !== null && requiredBytes <= capacityBytes;
  const capacityPercent = requiredBytes !== null && capacityBytes !== null && capacityBytes > 0
    ? Math.min(100, Math.round((requiredBytes / capacityBytes) * 100))
    : 0;
  const missingPassword = encryptionEnabled && password.length === 0;
  const canEncrypt = originReady && currentPayload !== null && fits && !missingPassword && !loading;

  const handleExec = async () => {
    if (!originCanvas.current || !originReady) {
      messageApi.error('请先导入并等待载体图片加载完成');
      return;
    }

    if (!currentPayload) {
      messageApi.error('请先选择要隐藏的内容');
      return;
    }

    if (missingPassword) {
      messageApi.error('请输入加密口令');
      return;
    }

    if (!fits) {
      messageApi.error('容量不足，请更换更大的载体图片或缩小隐藏内容');
      return;
    }

    const originContext = originCanvas.current.getContext('2d');
    if (!originContext) {
      messageApi.error('当前环境不支持 Canvas 2D');
      return;
    }

    const originImageData = originContext.getImageData(
      0,
      0,
      originCanvas.current.width,
      originCanvas.current.height,
    );

    setLoading(true);

    try {
      let payloadBytes = encodeImagePayload(currentPayload);

      if (encryptionEnabled) {
        payloadBytes = await encryptImagePayload(payloadBytes, password);
      }

      const resImageData = embedPayloadWithLSB(originImageData, payloadBytes, encryptionEnabled);

      if (!resImageData) {
        messageApi.error('失败：载体图片容量不足。请更换更大的载体图片或缩小隐藏内容。');
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = resImageData.width;
      canvas.height = resImageData.height;
      const context = canvas.getContext('2d');

      if (!context) {
        throw new Error('当前环境不支持 Canvas 2D');
      }

      context.putImageData(
        new ImageData(new Uint8ClampedArray(resImageData.data), resImageData.width, resImageData.height),
        0,
        0,
      );

      const pngBytes = await canvasToPngBytes(canvas);
      const savedPath = await saveBytes(pngBytes, 'stego-image.png', [
        { name: 'PNG 图片', extensions: ['png'] },
      ]);

      if (savedPath) {
        messageApi.success(encryptionEnabled ? '隐写并加密保存成功！' : '隐写并保存成功！');
      }
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '隐写或保存失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles['upload-image']}>
      {contextHolder}
      <div className="app-stack">
        <Alert
          title="图片隐写"
          description="先导入载体图片和要隐藏的内容，再点击“隐写并保存”。隐藏内容可以是图片、文本或任意文件；容量会提前检查，可选 AES-256-GCM 口令加密。请保存为 PNG 等无损格式，避免压缩导致信息丢失。"
          type="info"
          showIcon
        />
        <Form layout="vertical">
          <Form.Item label="隐藏内容类型">
            <div data-testid="hidden-type-select">
              <Segmented
                value={contentType}
                onChange={(value) => setContentType(value as ImagePayloadType)}
                options={[
                  { label: '隐藏图片', value: 'image' },
                  { label: '隐藏文本', value: 'text' },
                  { label: '隐藏文件', value: 'file' },
                ]}
              />
            </div>
          </Form.Item>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Form.Item label="载体图片">
              <Upload
                id="carrier-image-input"
                listType="picture"
                fileList={originFileList}
                onPreview={handlePreview(true)}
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
                  导入载体图片
                </Button>
              </Upload>
              <div className="mt-2 text-sm opacity-70" data-testid="carrier-capacity">
                {carrierInfo
                  ? `载体尺寸：${carrierInfo.width}×${carrierInfo.height}，可用容量：${formatBytes(carrierInfo.capacityBytes)}`
                  : '导入后会显示载体尺寸和可用容量'}
              </div>
            </Form.Item>

            <Form.Item
              label={contentType === 'image' ? '要隐藏的图片' : contentType === 'text' ? '要隐藏的文本' : '要隐藏的文件'}
            >
              {contentType === 'image' && (
                <Upload
                  id="secret-image-input"
                  listType="picture"
                  fileList={secretImageFileList}
                  onPreview={handlePreview(false)}
                  accept="image/*"
                  maxCount={1}
                  beforeUpload={() => false}
                  onChange={handleSecretImageChange}
                >
                  <Button
                    size="large"
                    block
                    icon={<UploadOutlined />}
                    disabled={secretImageFileList.length > 0}
                  >
                    导入要隐藏的图片
                  </Button>
                </Upload>
              )}

              {contentType === 'text' && (
                <TextArea
                  rows={4}
                  value={secretText}
                  placeholder="请输入要隐藏的文本..."
                  data-testid="secret-text-input"
                  onChange={(event) => setSecretText(event.currentTarget.value)}
                />
              )}

              {contentType === 'file' && (
                <Upload
                  id="secret-file-input"
                  listType="text"
                  fileList={secretFileList}
                  maxCount={1}
                  beforeUpload={() => false}
                  onChange={handleSecretFileChange}
                >
                  <Button
                    size="large"
                    block
                    icon={<UploadOutlined />}
                    disabled={secretFileList.length > 0}
                  >
                    选择要隐藏的文件
                  </Button>
                </Upload>
              )}
            </Form.Item>
          </div>

          <Form.Item label="内容加密">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Switch
                  checked={encryptionEnabled}
                  onChange={setEncryptionEnabled}
                  data-testid="encryption-switch"
                />
                <span>使用 AES-256-GCM 加密隐藏内容</span>
              </div>
              {encryptionEnabled && (
                <Input.Password
                  size="large"
                  value={password}
                  placeholder="请输入加密口令"
                  autoComplete="new-password"
                  data-testid="encrypt-password"
                  onChange={(event) => setPassword(event.currentTarget.value)}
                />
              )}
              <Typography.Text type="secondary">
                加密后需要输入相同口令才能解析；不加密时只是隐写，并不意味着内容被加密。
              </Typography.Text>
            </div>
          </Form.Item>

          <Form.Item label="容量预检">
            <div className="app-stack" data-testid="capacity-precheck">
              {capacityBytes === null ? (
                <Typography.Text type="secondary">请先导入载体图片，之后会显示可用容量。</Typography.Text>
              ) : requiredBytes === null ? (
                <Typography.Text type="secondary">
                  载体可用容量：{formatBytes(capacityBytes)}。请选择要隐藏的内容。
                </Typography.Text>
              ) : (
                <>
                  <Progress
                    percent={capacityPercent}
                    status={fits ? 'normal' : 'exception'}
                    showInfo={false}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>
                      隐藏内容需要：{formatBytes(requiredBytes)}
                      {encryptionEnabled ? '（含加密开销）' : ''}
                    </span>
                    <span>载体可用：{formatBytes(capacityBytes)}</span>
                  </div>
                  {!fits && (
                    <Alert
                      type="error"
                      showIcon
                      title={`容量不足，还差 ${formatBytes(requiredBytes - capacityBytes)}`}
                      description="请更换更大的载体图片，或缩小要隐藏的内容。"
                    />
                  )}
                  {missingPassword && (
                    <Alert type="warning" showIcon title="请输入加密口令" />
                  )}
                </>
              )}
            </div>
          </Form.Item>

          <Form.Item className="app-form-actions">
            <Button
              type="primary"
              size="large"
              block
              onClick={() => void handleExec()}
              loading={loading}
              disabled={!canEncrypt}
              data-testid="encrypt-stego-button"
            >
              隐写并保存
            </Button>
          </Form.Item>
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
      <canvas ref={secretCanvas} style={{ display: 'none' }} />
    </div>
  );
}
