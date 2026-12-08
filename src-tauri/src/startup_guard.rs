// 一维AI 启动失败降级（2026-11-28 闪退修复）。
//
// 背景：之前 `run()` 里是 `.build(...).expect("error while building tauri application")`，
// setup 里任何一步失败（app_data_dir、WebviewWindowBuilder::build 等）都会 panic，
// panic 穿过 JNI 就是 SIGABRT——进程直接 abort，用户只看到闪退，没有任何提示，
// Java 层的 UncaughtExceptionHandler 也抓不到。
//
// 降级规则：
// 1. setup 里不再用 `?` 把 WebView 创建失败抛出去，失败时先记日志、再弹原生提示，
//    然后返回 Ok(())，不让 panic 发生；
// 2. 万一 build 本身仍失败/ panic，外层用 catch_unwind 接住，同样记日志 + 弹提示，
//    最后用 std::process::exit(2) 正常退出进程（不是 abort，不会弹“应用已停止”）；
// 3. 提示走 JNI 调 Kotlin 的 YiweiStartupToast（主线程 Looper 上弹 AlertDialog），
//    不依赖 Tauri 窗口——窗口都建不出来的时候，Tauri 的 dialog 根本不可用。

use std::path::PathBuf;
use std::sync::OnceLock;

static STARTUP_CACHE_DIR: OnceLock<PathBuf> = OnceLock::new();

/// setup 一开始就记下 cache 目录，供失败路径写诊断日志用。
pub fn note_cache_dir(dir: PathBuf) {
  let _ = STARTUP_CACHE_DIR.set(dir);
}

fn startup_log_path() -> Option<PathBuf> {
  STARTUP_CACHE_DIR
    .get()
    .map(|d| d.join("yiwei-startup-error.log"))
}

/// 把启动失败原因写进 cacheDir/yiwei-startup-error.log（无需权限，用户无需 adb 即可提供）。
/// 写失败也不要紧：安静吞掉，提示通道还在。
pub fn record_startup_failure(msg: &str) {
  if let Some(path) = startup_log_path() {
    let body = format!(
      "yiwei-ai startup failure\npackage: me.yiwei.ai\nversion: {}\n{}\n",
      env!("CARGO_PKG_VERSION"),
      msg
    );
    let _ = std::fs::write(&path, body);
  }
  eprintln!("[yiwei-ai] startup failure: {msg}");
}

/// 经 JNI 弹原生启动失败对话框（Android only）。
/// 用 ndk-context 拿 JavaVM + Activity（Tauri 启动时已初始化），再调 Kotlin 侧的
/// `YiweiStartupToast.showStartupError(Context, String)`；Kotlin 侧会 post 到
/// 主线程 Looper 再弹 AlertDialog，所以 Rust 在哪个线程调都没关系。
/// 全程 best-effort：任何一步失败只记 eprintln，绝不 panic。
#[cfg(target_os = "android")]
pub fn show_startup_error(msg: &str) {
  // ndk_context::android_context() 在未初始化时会 panic，整个 JNI 块包进
  // catch_unwind：提示通道失败也不能再制造一次 panic。
  let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
    (|| -> Result<(), String> {
      let ctx = ndk_context::android_context();
      let vm_ptr = ctx.vm().cast::<jni::sys::JavaVM>();
      let activity = ctx.context() as jni::sys::jobject;
      if vm_ptr.is_null() || activity.is_null() {
        return Err("AndroidContext vm/context is null".to_string());
      }
      let vm = unsafe { jni::JavaVM::from_raw(vm_ptr) }.map_err(|e| e.to_string())?;
      let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
      // 2026-12-08 修：不要在原生线程上直接 FindClass——JNI 规范里 FindClass
      // 用系统类加载器，应用的类（YiweiStartupToast 在 dex 里）找不到，会抛
      // ClassNotFoundException，兜底提示本身崩掉。改走 Activity 的类加载器
      // （Context.getClassLoader().loadClass），它能看到应用 dex 里的类。
      // 任何一步失败仍只记 eprintln，不 panic（本函数全程 best-effort）。
      let activity_obj = unsafe { jni::objects::JObject::from_raw(activity) };
      let loader = env
        .call_method(
          &activity_obj,
          "getClassLoader",
          "()Ljava/lang/ClassLoader;",
          &[],
        )
        .map_err(|e| {
          let _ = env.exception_clear();
          e.to_string()
        })?
        .l()
        .map_err(|e| e.to_string())?;
      let name = env.new_string("me.yiwei.ai.YiweiStartupToast").map_err(|e| {
        let _ = env.exception_clear();
        e.to_string()
      })?;
      let cls_obj = env
        .call_method(
          loader,
          "loadClass",
          "(Ljava/lang/String;)Ljava/lang/Class;",
          &[jni::objects::JValue::from(&jni::objects::JObject::from(name))],
        )
        .map_err(|e| {
          let _ = env.exception_clear();
          e.to_string()
        })?
        .l()
        .map_err(|e| e.to_string())?;
      let cls = jni::objects::JClass::from(cls_obj);
      let jmsg = env.new_string(msg).map_err(|e| e.to_string())?;
      let msg_obj: jni::objects::JObject = jmsg.into();
      env
        .call_static_method(
          cls,
          "showStartupError",
          "(Landroid/content/Context;Ljava/lang/String;)V",
          &[
            jni::objects::JValue::from(&activity_obj),
            jni::objects::JValue::from(&msg_obj),
          ],
        )
        .map_err(|e| e.to_string())?;
      Ok(())
    })()
  }));
  match outcome {
    Ok(Ok(())) => {}
    Ok(Err(e)) => eprintln!("[yiwei-ai] show_startup_error failed: {e}"),
    Err(_) => eprintln!("[yiwei-ai] show_startup_error panicked (android context not ready)"),
  }
}

/// 非 Android 目标上的空实现（本工程只编 Android，但要保证模块能编译）。
#[cfg(not(target_os = "android"))]
pub fn show_startup_error(_msg: &str) {}
