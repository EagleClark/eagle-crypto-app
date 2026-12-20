import { beforeEach, describe, expect, it } from 'vitest';
import { theme } from 'antd';
import { useTheme } from '@/app/lib/store/theme';

describe('主题状态', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useTheme.setState({
      theme: 'dark',
      algorithm: theme.darkAlgorithm,
    });
  });

  it('初始化时读取 localStorage 中的主题', () => {
    window.localStorage.setItem('theme', 'light');
    useTheme.getState().init();
    expect(useTheme.getState().theme).toBe('light');
    expect(useTheme.getState().algorithm).toBe(theme.defaultAlgorithm);
  });

  it('localStorage 无值或值非法时使用深色主题', () => {
    window.localStorage.setItem('theme', 'purple');
    useTheme.getState().init();
    expect(useTheme.getState().theme).toBe('dark');
    expect(useTheme.getState().algorithm).toBe(theme.darkAlgorithm);
  });

  it('切换主题会更新状态并持久化', () => {
    useTheme.getState().switchTheme();
    expect(useTheme.getState().theme).toBe('light');
    expect(useTheme.getState().algorithm).toBe(theme.defaultAlgorithm);
    expect(window.localStorage.getItem('theme')).toBe('light');

    useTheme.getState().switchTheme();
    expect(useTheme.getState().theme).toBe('dark');
    expect(useTheme.getState().algorithm).toBe(theme.darkAlgorithm);
    expect(window.localStorage.getItem('theme')).toBe('dark');
  });
});
