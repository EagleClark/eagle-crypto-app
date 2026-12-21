'use client'

import React, { ChangeEvent, useState } from 'react';
import { Alert, Button, Divider, Form, Input, message, Space } from 'antd';
import { useCopy } from './useCopy';
import { embedHiddenText, extractHiddenText } from '../lib/stego/textStego';

const { TextArea } = Input;

export default function TextSteganography() {
  const [form1] = Form.useForm();
  const [form2] = Form.useForm();
  const [yourText, setYourText] = useState('');
  const [secretText, setSecretText] = useState('');
  const [resultText, setResultText, copyResult] = useCopy();
  const [steganographyText, setSteganographyText] = useState('');
  const [hiddenText, setHiddenText] = useState('');

  const handleTextChange = (event: ChangeEvent<HTMLTextAreaElement>, type: string) => {
    const { value } = event.currentTarget;
    switch (type) {
      case 'yourText':
        setYourText(value);
        break;
      case 'secretText':
        setSecretText(value);
        break;
      case 'resultText':
        setResultText(value);
        break;
      case 'steganographyText':
        setSteganographyText(value);
        break;
      case 'hiddenText':
        setHiddenText(value);
        break;
      default:
    }
  };

  const handleCopy = async () => {
    try {
      await copyResult();
      message.open({
        type: 'success',
        content: '复制成功',
      });
    } catch {
      message.open({
        type: 'error',
        content: '复制失败，请手动选中复制',
      });
    }
  };

  const steganography = () => {
    if (secretText.length === 0) {
      message.open({
        type: 'warning',
        content: '要隐写的文本不能为空',
      });
      return;
    }

    setResultText(embedHiddenText(yourText, secretText));
  };

  const antiStego = () => {
    if (steganographyText.length === 0) {
      message.open({
        type: 'warning',
        content: '要反隐写的文本不能为空',
      });

      return;
    }

    const { text } = extractHiddenText(steganographyText);

    if (text === null) {
      setHiddenText('');
      message.open({
        type: 'error',
        content: '未检测到隐写内容或文本格式无效',
      });
      return;
    }

    setHiddenText(text);
  };

  const handleReset = () => {
    setSteganographyText('');
    setHiddenText('');
  };

  return (
    <div>
      <Space orientation='vertical' className='w-full'>
        <Alert
          title="文本隐写"
          description="隐写结果包含不可见字符，复制、粘贴或转存时请保持原样；部分编辑器会自动清理这些字符，导致无法还原。建议仅在纯文本场景中使用。"
          type="info"
          showIcon
        />
        <Form
          layout='vertical'
          form={form1}
        >
          <Form.Item label="请输入明文文本">
            <TextArea
              allowClear
              placeholder="请输入..."
              rows={2}
              value={yourText}
              data-testid="text-stego-carrier"
              onChange={$event => handleTextChange($event, 'yourText')}
            />
          </Form.Item>
          <Form.Item label="请输入要隐写的文本">
            <TextArea
              allowClear
              placeholder="请输入..."
              rows={2}
              value={secretText}
              data-testid="text-stego-secret"
              onChange={$event => handleTextChange($event, 'secretText')}
            />
          </Form.Item>
          <Form.Item label="生成的隐写文本">
              <TextArea
                allowClear
                placeholder="隐写结果在此显示..."
                rows={2}
                value={resultText}
                data-testid="text-stego-result"
                onChange={$event => handleTextChange($event, 'resultText')}
              />
          </Form.Item>
          <Form.Item className="app-form-actions">
            <div className='w-full mt-2 flex'>
              <Button type="primary" className='w-1/2' data-testid="text-stego-embed" onClick={steganography}>
                {'隐写'}
              </Button>
              <Button className='ml-2 w-1/2' onClick={handleCopy}>
                {'复制结果'}
              </Button>
            </div>
          </Form.Item>
        </Form>

        <Divider></Divider>

        <Form
          layout='vertical'
          form={form2}
        >
          <Form.Item label="请输入要反隐写的文本">
            <TextArea
              allowClear
              placeholder="请输入..."
              rows={2}
              value={steganographyText}
              data-testid="text-stego-input"
              onChange={$event => handleTextChange($event, 'steganographyText')}
            />
          </Form.Item>
          <Form.Item label="隐写的文本">
              <TextArea
                allowClear
                placeholder="反隐写结果在此显示..."
                rows={2}
                value={hiddenText}
                data-testid="text-stego-hidden"
                onChange={$event => handleTextChange($event, 'hiddenText')}
              />
          </Form.Item>
          <Form.Item className="app-form-actions">
            <div className='w-full mt-2 flex'>
              <Button type="primary" className='w-1/2' data-testid="text-stego-extract" onClick={antiStego}>
                {'反隐写'}
              </Button>
              <Button className='ml-2 w-1/2' onClick={handleReset}>
                {'重置'}
              </Button>
            </div>
          </Form.Item>
        </Form>
      </Space>
    </div>
  );
}
