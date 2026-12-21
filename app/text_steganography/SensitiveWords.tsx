'use client'

import React, { ChangeEvent, useState } from 'react';
import { Alert, Button, Form, Input, message, Space } from 'antd';
import { useCopy } from './useCopy';
import { insertZeroWidthChars } from '../lib/stego/textStego';

const { TextArea } = Input;

export default function SensitiveWords() {
  const [form] = Form.useForm();
  const [yourText, setYourText] = useState('');
  const [resultText, setResultText, copy] = useCopy();

  const handleTextChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setYourText(event.currentTarget.value);
  };

  const handleResTextChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setResultText(event.currentTarget.value);
  };

  const handleDealText = () => {
    setResultText(insertZeroWidthChars(yourText));
  };

  const handleCopy = async () => {
    try {
      await copy();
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

  return (
    <div>
      <Space orientation='vertical' className='w-full'>
        <Alert
          title="敏感词绕过（仅限学习与娱乐）"
          description="处理结果只在部分平台或部分场景有效，可能影响文本正常显示；请勿用于规避平台审核或任何违法违规用途。"
          type="info"
          showIcon
        />
        <Form
        layout='vertical'
        form={form}
        >
          <Form.Item label="请输入明文文本">
            <TextArea
              allowClear
              placeholder="请输入..."
              rows={4}
              value={yourText}
              data-testid="sensitive-words-input"
              onChange={handleTextChange}
            />
          </Form.Item>
          <Form.Item label="处理结果">
            <TextArea
              allowClear
              placeholder="处理结果将在此处显示..."
              rows={4}
              value={resultText}
              data-testid="sensitive-words-result"
              onChange={handleResTextChange}
            />
          </Form.Item>
          <Form.Item className="app-form-actions">
            <div className='w-full mt-2 flex'>
              <Button
                type="primary"
                size="large"
                className='w-1/2'
                data-testid="sensitive-words-process"
                onClick={handleDealText}
              >
                {'处理文本'}
              </Button>
              <Button
                size="large"
                className='ml-2 w-1/2'
                onClick={handleCopy}
              >
                {'复制结果'}
              </Button>
            </div>
          </Form.Item>
        </Form>
      </Space>
    </div>
  );
}
