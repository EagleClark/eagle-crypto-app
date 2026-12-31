import { describe, expect, it } from 'vitest';
import tauriConfig from '../../src-tauri/tauri.conf.json';

describe('桌面窗口配置', () => {
  it('默认与最小尺寸为完整导航预留足够空间', () => {
    const mainWindow = tauriConfig.app.windows[0];

    expect(mainWindow.label).toBe('main');
    expect(mainWindow.width).toBe(1280);
    expect(mainWindow.height).toBe(800);
    expect(mainWindow.minWidth).toBe(1024);
    expect(mainWindow.minHeight).toBe(720);
    expect(mainWindow.resizable).toBe(true);
  });
});
