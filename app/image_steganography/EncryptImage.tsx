'use client'

import React, { useRef, useState } from 'react';
import { useImage, FileType } from './useImage';
import { Alert, Button, Image, message, Space, Upload, UploadFile, UploadProps } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import styles from './Styles.module.scss';
import { encryptWithLSB } from './lsbUtils';
import { canvasToPngBytes } from '../lib/platform/canvas';
import { saveBytes } from '../lib/platform/fileIo';

export default function EncryptImage() {
  const originCanvas = useRef<HTMLCanvasElement>(null);
  const secretCanvas = useRef<HTMLCanvasElement>(null);
  const [, loadOriginImage, , resetOriginImage] = useImage(originCanvas);
  const [, loadSecretImage, , resetSecretImage] = useImage(secretCanvas);
  const [originSrc, setOriginSrc] = useState('');
  const [secretSrc, setSecretSrc] = useState('');
  const [originFileList, setOriginFileList] = useState<UploadFile[]>([]);
  const [secretFileList, setSecretFileList] = useState<UploadFile[]>([]);
  const [originReady, setOriginReady] = useState(false);
  const [secretReady, setSecretReady] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState('');
  const [loading, setLoading] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();

  const handlePreview = (isOrigin: boolean) => (file: UploadFile) => {
    if (!file.url && !file.preview) {
      file.preview = isOrigin ? originSrc : secretSrc;
    }

    setPreviewImage(file.url || (file.preview as string));
    setPreviewOpen(true);
  };

  const handleOriginChange: UploadProps['onChange'] = async ({ fileList: newFileList }) => {
    setOriginFileList(newFileList);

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
      messageApi.error(error instanceof Error ? error.message : '读取载体图片失败');
    }
  };

  const handleSecretChange: UploadProps['onChange'] = async ({ fileList: newFileList }) => {
    setSecretFileList(newFileList);

    if (newFileList.length === 0) {
      setSecretReady(false);
      setSecretSrc('');
      resetSecretImage();
      return;
    }

    const file = newFileList[0].originFileObj as FileType | undefined;
    if (!file) {
      return;
    }

    setSecretReady(false);
    try {
      const base64Url = await loadSecretImage(file);
      setSecretSrc(base64Url);
      setSecretReady(true);
    } catch (error) {
      setSecretFileList([]);
      messageApi.error(error instanceof Error ? error.message : '读取图片失败');
    }
  };

  const handleExec = async () => {
    if (!originCanvas.current || !secretCanvas.current || !originReady || !secretReady) {
      messageApi.error('请先导入并等待两张图片加载完成');
      return;
    }

    const originContext = originCanvas.current.getContext('2d');
    const secretContext = secretCanvas.current.getContext('2d');

    if (!originContext || !secretContext) {
      messageApi.error('当前环境不支持 Canvas 2D');
      return;
    }

    const originImageData = originContext.getImageData(
      0,
      0,
      originCanvas.current.width,
      originCanvas.current.height,
    );
    const secretImageData = secretContext.getImageData(
      0,
      0,
      secretCanvas.current.width,
      secretCanvas.current.height,
    );

    setLoading(true);

    try {
      const resImageData = encryptWithLSB(originImageData, secretImageData);

      if (!resImageData) {
        messageApi.error('失败：载体图片容量不足。载体像素数至少约为隐藏图片像素数的 11 倍');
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
        messageApi.success('隐写并保存成功！');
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
      <Space orientation='vertical' className='w-full'>
        <Alert
          title="本功能采用LSB图片隐写术，仅供休闲娱乐使用。"
          description="使用方法：先导入载体图片和要隐匿的图片（载体像素数至少约为隐藏图片的 11 倍，否则会出现信息丢失），两张图片加载完成后下方会显示“隐写并保存”按钮。隐写仅使用 RGB 通道，不会破坏透明通道。"
          type="info"
          showIcon
        />
        <div className='w-full mt-2 flex gap-x-2'>
          <Upload
            id="carrier-image-input"
            listType="picture"
            fileList={originFileList}
            onPreview={handlePreview(true)}
            className="w-1/2"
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
              {'导入载体图片'}
            </Button>
          </Upload>

          <Upload
            id="secret-image-input"
            listType="picture"
            fileList={secretFileList}
            onPreview={handlePreview(false)}
            className='ml-2 w-1/2'
            accept="image/*"
            maxCount={1}
            beforeUpload={() => false}
            onChange={handleSecretChange}
          >
            <Button
              size="large"
              block
              icon={<UploadOutlined />}
              disabled={secretFileList.length > 0}
            >
              {'导入要隐匿的图片'}
            </Button>
          </Upload>
        </div>
        {previewImage && (
          <Image
            alt=''
            wrapperStyle={{ display: 'none' }}
            preview={{
              visible: previewOpen,
              onVisibleChange: (visible) => setPreviewOpen(visible),
              afterOpenChange: (visible) => !visible && setPreviewImage(''),
            }}
            src={previewImage}
          />
        )}
        {originReady && secretReady && (
          <Button
            size="large"
            type='primary'
            block
            onClick={handleExec}
            loading={loading}
            data-testid="encrypt-stego-button"
          >
            {'隐写并保存'}
          </Button>
        )}
      </Space>
      <canvas ref={originCanvas} style={{ display: 'none' }} />
      <canvas ref={secretCanvas} style={{ display: 'none' }} />
    </div>
  );
}
