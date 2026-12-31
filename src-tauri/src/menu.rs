use tauri::menu::{AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Runtime};

// 应用菜单项（界面已全部汉化）
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
  let metadata = AboutMetadata {
    name: Some("eagle-crypto-app".into()),
    version: Some(env!("CARGO_PKG_VERSION").into()),
    short_version: Some(format!(
      "{}.{}",
      env!("CARGO_PKG_VERSION_MAJOR"),
      env!("CARGO_PKG_VERSION_MINOR")
    )),
    authors: Some(vec!["Eagle Clark".into()]),
    comments: Some("本地加解密、数字签名、编码与隐写学习工具".into()),
    copyright: Some("Copyright © 2024-2026 Eagle Clark".into()),
    license: Some("MIT License".into()),
    website: Some("https://github.com/EagleClark/eagle-crypto-app".into()),
    website_label: Some("项目主页".into()),
    credits: Some("使用 Tauri、Rust、Next.js、Ant Design 与 @noble 构建".into()),
    icon: None,
  };

  let file_menu = Submenu::with_items(
    app,
    "文件",
    true,
    &[&PredefinedMenuItem::quit(app, Some("退出"))?],
  )?;

  let edit_menu = Submenu::with_items(
    app,
    "编辑",
    true,
    &[
      &PredefinedMenuItem::undo(app, Some("撤销"))?,
      &PredefinedMenuItem::redo(app, Some("重做"))?,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::cut(app, Some("剪切"))?,
      &PredefinedMenuItem::copy(app, Some("复制"))?,
      &PredefinedMenuItem::paste(app, Some("粘贴"))?,
      &PredefinedMenuItem::select_all(app, Some("全选"))?,
    ],
  )?;

  let window_menu = Submenu::with_items(
    app,
    "窗口",
    true,
    &[
      &PredefinedMenuItem::minimize(app, Some("最小化"))?,
      &PredefinedMenuItem::maximize(app, Some("最大化"))?,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::close_window(app, Some("关闭窗口"))?,
    ],
  )?;

  let about_project = MenuItem::with_id(app, "project", "关于项目", true, None::<&str>)?;
  let about_author = MenuItem::with_id(app, "author", "关于作者", true, None::<&str>)?;
  let check_update = MenuItem::with_id(app, "check-update", "检查更新…", true, None::<&str>)?;

  let help_menu = Submenu::with_items(
    app,
    "帮助",
    true,
    &[
      &check_update,
      &PredefinedMenuItem::separator(app)?,
      &about_project,
      &about_author,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::about(app, Some("关于本应用"), Some(metadata))?,
    ],
  )?;

  Menu::with_items(app, &[&file_menu, &edit_menu, &window_menu, &help_menu])
}

// 应用菜单处理事件：通知前端打开可复制链接的弹窗
pub fn handle_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
  match event.id().as_ref() {
    "project" => {
      let _ = app.emit("about-dialog", "project");
    }
    "author" => {
      let _ = app.emit("about-dialog", "author");
    }
    "check-update" => {
      let _ = app.emit("update-check-requested", ());
    }
    _ => {}
  }
}
