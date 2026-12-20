'use client';

import React, { useRef } from 'react';
import { Button, message } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import type { ButtonProps } from 'antd';
import { bytesToUtf8 } from '../lib/crypto/bytes';
import { isTauriRuntime, pickTauriFile, readBrowserFile } from '../lib/platform/fileIo';

interface KeyFileImportProps {
  label: string;
  testId: string;
  onLoaded: (text: string, fileName: string) => void;
  type?: ButtonProps['type'];
  size?: ButtonProps['size'];
}

export default function KeyFileImport({
  label,
  testId,
  onLoaded,
  type = 'default',
  size = 'middle',
}: KeyFileImportProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [messageApi, contextHolder] = message.useMessage();

  const loadText = (bytes: Uint8Array, fileName: string) => {
    try {
      onLoaded(bytesToUtf8(bytes), fileName);
      messageApi.success(`已导入 ${fileName}`);
    } catch {
      messageApi.error('文件不是有效的 UTF-8 文本密钥/证书');
    }
  };

  const handleChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];

    if (!file) {
      return;
    }

    try {
      loadText(await readBrowserFile(file), file.name);
    } catch {
      messageApi.error('读取文件失败');
    } finally {
      input.value = '';
    }
  };

  const handleClick = async () => {
    if (!isTauriRuntime()) {
      inputRef.current?.click();
      return;
    }

    try {
      const picked = await pickTauriFile();
      if (picked?.bytes) {
        loadText(picked.bytes, picked.name);
      }
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '选择文件失败');
    }
  };

  return (
    <>
      {contextHolder}
      <input
        ref={inputRef}
        type="file"
        accept=".pem,.crt,.cer,.key,.pub,.txt"
        style={{ display: 'none' }}
        data-testid={`${testId}-input`}
        onChange={handleChange}
      />
      <Button
        type={type}
        size={size}
        icon={<UploadOutlined />}
        data-testid={testId}
        onClick={() => void handleClick()}
      >
        {label}
      </Button>
    </>
  );
}
