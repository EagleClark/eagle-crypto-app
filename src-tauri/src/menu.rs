use tauri::menu::{AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::DialogExt;

// 应用菜单项
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
  let name = &app.package_info().name;

  // 应用主菜单
  let app_menu = Submenu::with_items(
    app,
    name,
    true,
    &[
      &PredefinedMenuItem::about(app, Some("About"), Some(AboutMetadata::default()))?,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::hide(app, Some("Hide"))?,
      &PredefinedMenuItem::minimize(app, Some("Minimize"))?,
      &PredefinedMenuItem::maximize(app, Some("Maximize"))?,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::quit(app, Some("Quit"))?,
    ],
  )?;

  // 作者菜单（自定义菜单）
  let author_menu = Submenu::with_items(
    app,
    "About",
    true,
    &[
      &MenuItem::with_id(app, "project", "About project", true, None::<&str>)?,
      &MenuItem::with_id(app, "author", "About author", true, None::<&str>)?,
    ],
  )?;

  Menu::with_items(app, &[&app_menu, &author_menu])
}

// 应用菜单处理事件
pub fn handle_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
  match event.id().as_ref() {
    "project" => {
      app
        .dialog()
        .message("https://github.com/EagleClark/eagle-crypto-app")
        .title("Project address")
        .show(|_| {});
    }
    "author" => {
      app
        .dialog()
        .message("https://eagle90.com")
        .title("Eagle Clark's Blog")
        .show(|_| {});
    }
    _ => {}
  }
}
