/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * 兼容入口：某些运行环境（例如 IDE 内嵌的 Node / Electron）中
 * process.execPath 的文件名不是 node，导致 @tauri-apps/cli 误判自身的调用方式。
 * 这里先把它修正为 node，再交给官方 CLI 处理。
 */
process.argv[0] = 'node';

require('@tauri-apps/cli/tauri.js');
