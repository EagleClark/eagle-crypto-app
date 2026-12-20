'use client'

import React, { useRef, useState } from 'react';
import { useImage, FileType } from './useImage';
import { Alert, Button, Image, message, Space, Upload, UploadFile, UploadProps } from 'antd';
import { SaveOutlined, UnlockOutlined, UploadOutlined } from '@ant-design/icons';
import styles from './Styles.module.scss';
import { decryptWithLSB, type PixelData } from './lsbUtils';
import { canvasToPngBytes } from '../lib/platform/canvas';
import { saveBytes } from '../lib/platform/fileIo';

export default function DecryptImage() {
  const originCanvas = useRef<HTMLCanvasElement>(null);
  const [, loadOriginImage, , resetOriginImage] = useImage(originCanvas);
  const [originSrc, setOriginSrc] = useState('');
  const [originFileList, setOriginFileList] = useState<UploadFile[]>([]);
  const [decryptFileList, setDecryptFileList] = useState<UploadFile[]>([]);
  const [originReady, setOriginReady] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState('');
  const [loading, setLoading] = useState(false);
  const [saveLoading, setSaveLoading] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();
  const decryptImageData = useRef<PixelData | null>(null);
  const decryptWidthPixels = useRef(0);
  const decryptHeightPixels = useRef(0);

  const handlePreview = (file: UploadFile) => {
    if (!file.url && !file.preview) {
      // 导入的图片使用 preview 属性
      file.preview = originSrc;
    }

    // 解析的图片使用 url 属性
    setPreviewImage(file.url || (file.preview as string));
    setPreviewOpen(true);
  };

  const handleOriginChange: UploadProps['onChange'] = async ({ fileList: newFileList }) => {
    setOriginFileList(newFileList);
    setDecryptFileList([]);
    decryptImageData.current = null;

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

  const handleDecrpytChange: UploadProps['onChange'] = async ({ fileList: newFileList }) => {
    if (newFileList.length === 0) {
      setDecryptFileList(newFileList);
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

    setLoading(true);

    try {
      const { resImageData, widthPixels, heightPixels } = decryptWithLSB(originImageData);

      if (!resImageData) {
        messageApi.error('图片不含有隐写内容或解析失败！');
        setDecryptFileList([]);
        decryptImageData.current = null;
        return;
      }

      decryptImageData.current = resImageData;
      decryptWidthPixels.current = widthPixels;
      decryptHeightPixels.current = heightPixels;

      const canvas = document.createElement('canvas');
      canvas.width = widthPixels;
      canvas.height = heightPixels;
      const renderContext = canvas.getContext('2d');

      if (!renderContext) {
        throw new Error('当前环境不支持 Canvas 2D');
      }

      renderContext.putImageData(
        new ImageData(new Uint8ClampedArray(resImageData.data), widthPixels, heightPixels),
        0,
        0,
      );

      setDecryptFileList([{
        uid: '-1',
        name: 'image.png',
        status: 'done',
        url: canvas.toDataURL('image/png'),
      }]);

      messageApi.success('解析成功！');
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '解析失败');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!decryptImageData.current) {
      messageApi.error('图片不含有隐写内容或解析失败！');
      return;
    }

    setSaveLoading(true);

    try {
      const canvas = document.createElement('canvas');
      canvas.width = decryptWidthPixels.current;
      canvas.height = decryptHeightPixels.current;
      const context = canvas.getContext('2d');

      if (!context) {
        throw new Error('当前环境不支持 Canvas 2D');
      }

      context.putImageData(
        new ImageData(new Uint8ClampedArray(decryptImageData.current.data), canvas.width, canvas.height),
        0,
        0,
      );

      const pngBytes = await canvasToPngBytes(canvas);
      const savedPath = await saveBytes(pngBytes, 'decrypted-image.png', [
        { name: 'PNG 图片', extensions: ['png'] },
      ]);

      if (savedPath) {
        messageApi.success('保存成功！');
      }
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '保存失败');
    } finally {
      setSaveLoading(false);
    }
  };

  return (
    <div className={styles['upload-image']}>
      {contextHolder}
      <Space orientation='vertical' className='w-full'>
        <Alert
          title="本功能用于解析本软件LSB隐写的图片，仅供休闲娱乐使用。"
          description="使用方法：先导入要解析的图片（图片格式尽量使用png，否则可能会出现信息丢失，无法解析），成功解析图片后下方会显示“保存图片”按钮。兼容旧版本隐写的图片。"
          type="info"
          showIcon
        />
        <div className='w-full mt-2 flex gap-x-2'>
          <Upload
            id="stego-image-input"
            listType="picture"
            fileList={originFileList}
            onPreview={handlePreview}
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
              {'导入要解析的图片'}
            </Button>
          </Upload>
          <Upload
            listType="picture"
            fileList={decryptFileList}
            onPreview={handlePreview}
            className="w-1/2"
            maxCount={1}
            openFileDialogOnClick={false}
            onChange={handleDecrpytChange}
          >
            <Button
              type="primary"
              size="large"
              block
              loading={loading}
              icon={<UnlockOutlined />}
              disabled={originFileList.length === 0 || !originReady}
              data-testid="decrypt-stego-button"
              onClick={handleDecrypt}
            >
              {'解析图片'}
            </Button>
          </Upload>
        </div>
        {decryptFileList.length > 0 && (
          <Button
            type="primary"
            size="large"
            block
            loading={saveLoading}
            icon={<SaveOutlined />}
            data-testid="save-decrypted-button"
            onClick={handleSave}
          >
            {'保存图片'}
          </Button>
        )}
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
      </Space>
      <canvas ref={originCanvas} style={{ display: 'none' }} />
    </div>
  );
}
