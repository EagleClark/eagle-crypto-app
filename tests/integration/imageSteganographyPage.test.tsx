import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import ImageSteganographyPage from '@/app/image_steganography/page';

describe('图片隐写页面', () => {
  it('渲染图片隐写与反隐写两个标签页', () => {
    render(<ImageSteganographyPage />);

    expect(screen.getByRole('tab', { name: '图片隐写' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '图片反隐写' })).toBeInTheDocument();
    expect(screen.getByText('导入载体图片')).toBeInTheDocument();
  });
});
