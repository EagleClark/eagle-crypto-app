# eagle-crypto-app

## 简介

这是一个使用 **Tauri 2 + Next.js 16** 开发的本地加解密 / 隐写学习工具。最初的目标是以项目驱动学习 Rust 与 Next.js，同时也包含作者对加密、隐写术等内容的兴趣。

本项目仅做开发学习、交流使用，不可用于其他目的。

## 功能

### 文件加解密

- 共提供 16 种算法（文本加解密 15 种、文件加解密 12 种），覆盖现代认证加密、传统分组密码、流密码、古典密码和编码。
- 每个算法都带有明确的安全标记（**安全 / 不安全**）与原因说明。
- 桌面端支持拖拽文件、系统文件对话框和保存对话框；浏览器预览时支持选择文件并下载结果（使用同一套加解密核心）。
- 支持兼容 **v0.3.x 旧版分块 AES-CBC 文件**：选择「AES-256-CBC（旧版 v0.3 兼容）」并输入旧口令即可解密。

### 文本加解密

- 独立页面，提供 15 种文本算法，可直接加解密文本并复制结果。
- 现代算法输出带算法标识封装（`EC2`）的 Base64 文本，解密时会校验算法标识，选错算法会给出明确提示。
- Base64 / Hex 与古典密码输出直观的可读文本。

### 文本隐写与敏感词绕过

- 新版文本隐写格式使用 UTF-8 字节 + 零宽字符承载任意文本（包括 emoji 和零宽字符本身），并兼容旧版 v0.3 隐写文本的反解。
- 敏感词绕过按 Unicode 码点插入零宽字符，不再拆开 emoji。

### 图片隐写

- LSB 图片隐写，仅写入 RGB 通道最低位，保持 Alpha 通道不变；仍可反解旧版 RGBA 通道生成的图片。
- 明确了容量要求（载体像素数至少约为隐藏图片的 11 倍）。
- 修复了图片加载与画布绘制竞态、保存时可能写入半成品文件等问题。

### 其他

- 主题切换并在刷新后保持（修复了只在首页初始化主题的问题）。
- 桌面端保留原「关于项目 / 关于作者」菜单。
- 响应式布局与侧边栏当前菜单高亮。

## 算法与安全分级

| 算法 | 标记 | 说明 |
| --- | --- | --- |
| AES-256-GCM | 安全 | AEAD 认证加密，可检测篡改；PBKDF2-HMAC-SHA512（210,000 次）+ 随机盐 / nonce |
| XChaCha20-Poly1305 | 安全 | AEAD 认证加密，24 字节随机 nonce，适合无 AES 硬件加速的设备 |
| AES-256-CBC + HMAC-SHA256 | 安全 | Encrypt-then-MAC，加密密钥与认证密钥独立派生 |
| AES-256-CBC（无认证） | 不安全 | 无完整性校验，存在填充预言与密文篡改风险 |
| AES-128-ECB | 不安全 | 相同明文分组产生相同密文分组，泄露结构 |
| DES-CBC | 不安全 | DES 有效密钥仅 56 位，已被暴力破解 |
| 3DES-CBC | 不安全 | 已被 NIST 弃用，64 位分组存在 Sweet32 等风险 |
| RC4 | 不安全 | 密钥流存在统计偏差，已被实际攻破 |
| XOR 重复密钥异或 | 不安全 | 已知明文 / 频率分析即可恢复密钥流 |
| 维吉尼亚密码 | 不安全 | 古典多表替换密码，可被频率分析破解 |
| 凯撒密码 / ROT13 / 埃特巴什 | 不安全 | 古典固定替换，可穷举或直接还原 |
| Base64 / Hex | 不安全 | 只是编码，不是加密，任何人都能还原 |
| AES-256-CBC（旧版 v0.3 兼容） | 不安全 | 仅用于打开旧文件；旧实现分块且无认证，建议解密后改用 AES-256-GCM |

> 「安全」指算法本身与封装方式采用带完整性校验的现代构造；实际安全性仍取决于口令强度。
> 「不安全」算法仅用于教学演示、谜题或兼容旧数据，请勿用于保护真实机密。

安全算法的加密流程：

1. 使用 PBKDF2-HMAC-SHA512（210,000 次迭代）从口令和每次随机生成的盐派生密钥；
2. 每次加密生成随机 nonce / IV；
3. AEAD 或 Encrypt-then-MAC 提供完整性校验；
4. 输出统一的 `EC2` 封装（算法标识 + 载荷），文本模式下再整体做 Base64。

## 技术栈

- **桌面端**：Tauri 2.13.1（Rust 侧只负责菜单、系统对话框与原子文件读写）
- **前端**：Next.js 16.5.3（静态导出）、React 19.3.1、Ant Design 6.7.4、Tailwind CSS 4.3.5、Zustand 5.1.0
- **密码学**：`@noble/ciphers` 2.5.0、`@noble/hashes` 2.5.1
- **构建 / 质量**：TypeScript 6.0.3、ESLint 10.17.0、Sass 2.2.0
- **测试**：Vitest 5.1.2 + Testing Library、Playwright 1.66.1、Rust 内置单元测试

> 说明：npm 上 TypeScript 最新版为 7.x，但 `eslint-config-next@16.5.3` 的 peer 要求 `<6.1.0`，因此锁定到最新兼容版本 6.0.3。

## 开发

安装依赖：

```bash
pnpm install
```

> 首次运行 E2E 测试前需要安装 Chromium：
>
> ```bash
> pnpm exec playwright install chromium
> ```

浏览器预览（所有功能可用，文件保存改为浏览器下载）：

```bash
pnpm dev
```

桌面端开发模式：

```bash
pnpm tauri dev
```

## 测试

```bash
# 类型检查与 Lint
pnpm typecheck
pnpm lint

# 单元测试 + 集成测试（Vitest / jsdom）
pnpm test
pnpm test:unit
pnpm test:integration
pnpm test:coverage

# E2E 测试（会先执行 pnpm build，再用 Playwright 驱动真实 Chromium 访问静态导出结果）
pnpm test:e2e

# 全量流水线
pnpm test:all

# Rust 单元测试
cargo test --manifest-path src-tauri/Cargo.toml
```

测试覆盖：

- **单元测试**：Base64 / Hex / UTF-8 工具、DES / 3DES / RC4 测试向量、所有算法的文本与二进制往返、安全算法的错误口令与篡改检测、旧版 AES-CBC 文件格式（与 Node OpenSSL 交叉验证）、文本隐写新旧格式、LSB 图片隐写新旧格式与容量边界、主题状态等。
- **集成测试**：文本加解密页面、文件加解密页面（真实文件输入 + Blob 输出校验）、文本隐写 / 敏感词绕过页面、图片隐写页面渲染。
- **E2E 测试**：首页跳转、菜单导航、主题持久化、文本加解密（含不安全算法标记与算法不匹配提示）、文件加解密（真实下载文件往返）、文本隐写 / 敏感词绕过、图片隐写与反隐写（使用真实 PNG 与 Canvas，逐像素比对还原结果）。
- **Rust 测试**：Base64 往返、原子写入覆盖已有文件、缺失目录错误处理。

## 打包

前端静态导出：

```bash
pnpm build
# 生成 build/ 目录
pnpm start
# 本地静态服务器：http://127.0.0.1:4173
```

桌面端打包（Windows 下默认生成 NSIS 安装包与 MSI）：

```bash
pnpm tauri build
```

构建产物位于 `src-tauri/target/release/bundle/` 下。

> `scripts/tauri-cli.cjs` 是一个兼容入口，用于修正某些运行环境（如 IDE 内嵌 Node / Electron）中 `process.execPath` 不是 `node` 时 Tauri CLI 的参数解析问题。`pnpm tauri ...` 已默认使用该入口，无需额外操作。

## 兼容性说明

- **旧文件解密**：v0.3.x 将每 512 字节明文独立用 AES-256-CBC（PKCS7）加密、口令补 `0` 到 32 字节作为密钥、IV 取密钥前 16 字节。新版本保留该算法的解密与加密（仅文件模式），并在界面标记为不安全。
- **旧文本隐写**：仍可反解 `U+200B` 分隔、`U+200C` / `U+200D` 表示 0/1 的旧版文本。
- **旧图片隐写**：仍可反解写入全部 RGBA 通道最低位的旧版图片；新版本只写入 RGB 通道。
- **浏览器预览**：不依赖 Tauri API，文件读写自动降级为浏览器文件输入与下载；系统保存对话框仅桌面端可用。

## 本次升级与修复摘要

1. **依赖升级**：Next.js 14 → 16、React 18 → 19、Ant Design 5 → 6、Zustand 4 → 5、Tauri 1 → 2、Tailwind CSS 3 → 4、ESLint 8 → 10（迁移到 flat config）、Sass 2、Vitest 5、Playwright 1.66，新增 `@noble/ciphers` / `@noble/hashes`。
2. **安全架构**：密码学核心迁移到 TypeScript（`app/lib/crypto`），算法元数据统一标记安全 / 不安全；Rust 侧改为最小权限的文件读写命令，使用原子写入。
3. **功能扩展**：新增文本加解密页面，共提供 16 种算法（3 种安全算法 + 13 种不安全算法 / 编码），文件与文本页面均支持算法选择与安全提示。
4. **测试补齐**：新增 Vitest 单元 / 集成测试、Playwright E2E 测试与 Rust 单元测试。
5. **Bug 修复**：
   - 文件加密使用追加模式导致覆盖已有文件时数据损坏、失败时留下半成品文件的问题；
   - 解密失败后残留新建文件的问题；
   - 只有在首页才初始化主题导致直接进入其它页面时主题丢失；
   - 图片隐写加载未完成即可点击导致读取空白画布；
   - 图片隐写修改 Alpha 通道最低位导致重新编码后数据可能损坏；
   - 文本隐写无法处理空文本 / 含零宽字符的秘密文本，旧格式解析遇到非法编码会抛异常；
   - 敏感词绕过按 UTF-16 拆分 emoji；
   - 侧边栏选中状态与当前路由不一致；
   - Tauri v1 API / allowlist 已废弃，迁移到 v2 capabilities；
   - 旧版依赖在新环境下的打包与 CLI 参数解析问题。

## 项目结构

```text
app/
  @aside/                 侧边栏（路由菜单、主题切换）
  @header/                顶部页面标题
  components/             算法选择器、安全标记、算法说明等共享组件
  file_crypto/            文件加解密页面
  text_crypto/            文本加解密页面
  text_steganography/     文本隐写、敏感词绕过
  image_steganography/    图片隐写 / 反隐写、LSB 工具
  lib/crypto/             加解密引擎（算法、密钥派生、封装、安全分级）
  lib/platform/           Tauri / 浏览器文件与 Canvas I/O 适配
  lib/stego/              文本隐写纯函数
  lib/store/              主题状态
  providers.tsx           Ant Design / 主题 / 布局 Provider
src-tauri/                Tauri v2 配置、Rust 命令、菜单、单元测试
scripts/                  静态服务器、Tauri CLI 兼容入口
tests/
  unit/                   单元测试
  integration/            React Testing Library 集成测试
  e2e/                    Playwright 端到端测试
```

## 免责声明

本项目仅做开发学习、交流使用，不可用于其他目的。请勿使用标记为「不安全」的算法保护任何敏感数据。
