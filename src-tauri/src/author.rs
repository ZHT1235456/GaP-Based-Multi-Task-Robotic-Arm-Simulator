use std::os::windows::process::CommandExt;
use std::{
    collections::HashMap,
    env, fs,
    io::Write,
    path::PathBuf,
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String, Arc<AtomicBool>>>);

impl Jobs {
    pub fn cancel_all(&self) {
        if let Ok(jobs) = self.0.lock() {
            for flag in jobs.values() {
                flag.store(true, Ordering::Relaxed);
            }
        }
    }
}

fn codex_path() -> Option<PathBuf> {
    let installed = env::var_os("LOCALAPPDATA")
        .map(|p| PathBuf::from(p).join("Programs/OpenAI/Codex/bin/codex.exe"));
    installed
        .into_iter()
        .chain(
            env::split_paths(&env::var_os("PATH").unwrap_or_default()).map(|p| p.join("codex.exe")),
        )
        .find(|p| p.is_file())
}

#[tauri::command]
pub fn has_codex() -> bool {
    codex_path().is_some()
}

#[tauri::command]
pub fn cancel_author(job: String, state: tauri::State<'_, Jobs>) {
    if let Ok(jobs) = state.0.lock() {
        if let Some(flag) = jobs.get(&job) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

// The only process callable from the UI is the graph author. It receives the
// task on stdin in its own empty directory, with shell and connector tools off.
fn run_author(job: &str, prompt: &str, cancelled: Arc<AtomicBool>) -> Result<String, String> {
    let exe = codex_path().ok_or("未找到本机 Codex，可选择内置编译器或 OpenRouter")?;
    let dir = env::temp_dir().join(format!("gap-author-{}-{job}", std::process::id()));
    fs::create_dir(&dir).map_err(|_| "无法创建生成作业目录")?;
    let output = dir.join("design.json");
    let log = dir.join("cli.log");
    let schema = dir.join("schema.json");
    let result = (|| {
        fs::write(&schema, include_str!("design.schema.json"))
            .map_err(|_| "无法初始化模型输出格式")?;
        let mut child = Command::new(exe)
            .args([
                "exec",
                "--ephemeral",
                "--ignore-user-config",
                "--skip-git-repo-check",
                "--sandbox",
                "read-only",
                "--disable",
                "shell_tool",
                "--disable",
                "apps",
                "--disable",
                "multi_agent",
                "-c",
                "web_search=\"disabled\"",
                "-c",
                "model_reasoning_effort=\"low\"",
                "--color",
                "never",
                "--output-schema",
            ])
            .arg(&schema)
            .arg("-o")
            .arg(&output)
            .arg("-")
            .current_dir(&dir)
            .creation_flags(0x08000000)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(fs::File::create(&log).map_err(|_| "无法创建生成日志")?)
            .spawn()
            .map_err(|e| format!("无法启动 Codex：{e}"))?;
        let written = child
            .stdin
            .take()
            .ok_or("无法打开模型输入")?
            .write_all(prompt.as_bytes());
        let start = Instant::now();
        loop {
            if written.is_err()
                || cancelled.load(Ordering::Relaxed)
                || start.elapsed() > Duration::from_secs(165)
            {
                let _ = child.kill();
                let _ = child.wait();
                return Err(if cancelled.load(Ordering::Relaxed) {
                    "已取消生成"
                } else if written.is_err() {
                    "无法发送生成任务"
                } else {
                    "Codex 生成超时，可重试或切换生成方式"
                }
                .into());
            }
            if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
                if !status.success() {
                    let diagnostic = fs::read_to_string(&log).unwrap_or_default().to_lowercase();
                    let why = if diagnostic.contains("usage limit") || diagnostic.contains("quota")
                    {
                        "模型额度不足"
                    } else if diagnostic.contains("401") || diagnostic.contains("not logged") {
                        "需要在本机登录 Codex"
                    } else if diagnostic.contains("network") || diagnostic.contains("connection") {
                        "模型连接失败"
                    } else {
                        "请检查本机 Codex 的登录状态和网络"
                    };
                    return Err(format!("Codex 生成失败。{why}"));
                }
                break;
            }
            thread::sleep(Duration::from_millis(95));
        }
        if fs::metadata(&output).map(|m| m.len()).unwrap_or(0) > 50000 {
            return Err("模型输出过长".into());
        }
        fs::read_to_string(&output).map_err(|_| "模型没有返回设计文件".into())
    })();
    let _ = fs::remove_file(output);
    let _ = fs::remove_file(log);
    let _ = fs::remove_file(schema);
    let _ = fs::remove_dir(dir);
    result
}

#[tauri::command]
pub async fn author_graph(
    job: String,
    prompt: String,
    state: tauri::State<'_, Jobs>,
) -> Result<String, String> {
    if job.len() != 36
        || !job.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-')
        || prompt.len() > 45000
    {
        return Err("生成请求格式无效".into());
    }
    let flag = Arc::new(AtomicBool::new(false));
    {
        let mut jobs = state.0.lock().map_err(|_| "生成状态不可用")?;
        if jobs.contains_key(&job) || jobs.len() >= 2 {
            return Err("请等待当前生成作业结束".into());
        }
        jobs.insert(job.clone(), flag.clone());
    }
    let id = job.clone();
    let response =
        tauri::async_runtime::spawn_blocking(move || run_author(&id, &prompt, flag)).await;
    if let Ok(mut jobs) = state.0.lock() {
        jobs.remove(&job);
    }
    response.map_err(|_| "生成进程意外结束".to_string())?
}
