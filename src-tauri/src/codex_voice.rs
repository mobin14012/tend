//! Optional, unofficial ChatGPT subscription transcription through Codex.
//! No agent session is created; credentials stay in Rust and are never persisted by Tend.
use std::{
    io::{BufRead, BufReader, Write},
    process::{Child, ChildStdin, Command, Stdio},
    sync::mpsc::{self, Receiver},
    time::Duration,
};

use serde::Deserialize;
use serde_json::{json, Value};
use zeroize::Zeroizing;

const TRANSCRIPTION_URL: &str = "https://chatgpt.com/backend-api/transcribe";
const RPC_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AccountResponse {
    account: Option<Account>,
    workspace_routing: Option<Workspace>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Account {
    #[serde(rename = "type")]
    kind: String,
    email: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Workspace {
    chatgpt_account_id: String,
    backend_origin: String,
    account_routing_override: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AuthStatus {
    auth_method: Option<String>,
    auth_token: Option<Zeroizing<String>>,
}

pub struct Connection {
    pub account_id: String,
    pub token: Zeroizing<String>,
}

struct AppServer {
    child: Child,
    input: ChildStdin,
    output: Receiver<Vec<u8>>,
    id: u32,
}

impl AppServer {
    fn start() -> Result<Self, String> {
        let mut process = Command::new("codex.exe");
        process
            .args(["app-server", "--listen", "stdio://"])
            .env_remove("OPENAI_API_KEY")
            .env_remove("CODEX_API_KEY")
            .env("CODEX_INTERNAL_APP_SERVER_REMOTE_CONTROL_DISABLED", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            process.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let mut child = process.spawn().map_err(|_| {
            "Codex is not installed or cannot be found. Install the official Codex CLI and try again."
                .to_string()
        })?;
        let input = child.stdin.take().ok_or("Could not connect to Codex.")?;
        let stdout = child.stdout.take().ok_or("Could not read Codex replies.")?;
        let (sender, output) = mpsc::sync_channel(8);
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            loop {
                let mut line = Vec::new();
                if reader
                    .read_until(b'\n', &mut line)
                    .ok()
                    .filter(|n| *n > 0)
                    .is_none()
                {
                    break;
                }
                if line.len() > 512 * 1024 || sender.send(line).is_err() {
                    break;
                }
            }
        });
        let mut server = Self {
            child,
            input,
            output,
            id: 0,
        };
        let _: Value = server.request(
            "initialize",
            json!({
                "clientInfo": {"name": "tend", "version": env!("CARGO_PKG_VERSION")},
                "capabilities": {"experimentalApi": true}
            }),
        )?;
        server.send(&json!({"method": "initialized"}))?;
        Ok(server)
    }

    fn send(&mut self, payload: &Value) -> Result<(), String> {
        serde_json::to_writer(&mut self.input, payload).map_err(|_| "Could not contact Codex.")?;
        self.input
            .write_all(b"\n")
            .and_then(|_| self.input.flush())
            .map_err(|_| "Could not contact Codex.".into())
    }

    fn request<T: serde::de::DeserializeOwned>(
        &mut self,
        method: &str,
        params: Value,
    ) -> Result<T, String> {
        self.id += 1;
        let id = self.id;
        self.send(&json!({"id": id, "method": method, "params": params}))?;
        let until = std::time::Instant::now() + RPC_TIMEOUT;
        loop {
            let line = Zeroizing::new(
                self.output
                    .recv_timeout(until.saturating_duration_since(std::time::Instant::now()))
                    .map_err(|_| {
                        "Codex did not respond. Check that it is installed and try again."
                    })?,
            );
            let response: RpcReply<T> =
                serde_json::from_slice(&line).map_err(|_| "Codex returned an unreadable reply.")?;
            if response.id.as_ref().and_then(Value::as_u64) != Some(id as u64) {
                continue;
            }
            if response.error.is_some() {
                return Err(
                    "Codex could not verify your ChatGPT sign-in. Run codex login and try again."
                        .into(),
                );
            }
            return response
                .result
                .ok_or_else(|| "Codex returned no account information.".into());
        }
    }

    fn account(&mut self) -> Result<(String, Option<String>), String> {
        let data: AccountResponse = self.request("account/read", json!({"refreshToken": false}))?;
        let account = data
            .account
            .ok_or("Sign in to ChatGPT using Codex first (codex login).")?;
        if account.kind != "chatgpt" {
            return Err("Codex is signed in with an API key, not ChatGPT. Use codex login to select ChatGPT.".into());
        }
        let route = data
            .workspace_routing
            .ok_or("Codex did not provide ChatGPT workspace routing.")?;
        if route.backend_origin != "https://chatgpt.com"
            || route.account_routing_override != "NO_CONSTRAINT"
        {
            return Err(
                "This Codex workspace uses a different route. Use an OpenAI-compatible provider."
                    .into(),
            );
        }
        let id = route.chatgpt_account_id;
        if id.is_empty() || id.len() >= 256 || !id.bytes().all(|b| b.is_ascii_graphic()) {
            return Err("Codex did not provide a valid ChatGPT account ID.".into());
        }
        Ok((id, account.email))
    }
}

#[derive(Deserialize)]
struct RpcReply<T> {
    id: Option<Value>,
    result: Option<T>,
    error: Option<Value>,
}

impl Drop for AppServer {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub fn check_login() -> Result<Option<String>, String> {
    AppServer::start()?.account().map(|(_, email)| email)
}

pub fn sign_in() -> Result<(), String> {
    let mut command = Command::new("codex.exe");
    command
        .arg("login")
        .env_remove("OPENAI_API_KEY")
        .env_remove("CODEX_API_KEY");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE
    }
    command.spawn().map(|_| ()).map_err(|_| {
        "Could not open Codex login. Install the official Codex CLI, then run codex login.".into()
    })
}

pub fn connection(refresh: bool) -> Result<Connection, String> {
    let mut server = AppServer::start()?;
    let (id, _) = server.account()?;
    let auth: AuthStatus = server.request(
        "getAuthStatus",
        json!({
            "includeToken": true, "refreshToken": refresh
        }),
    )?;
    if auth.auth_method.as_deref() != Some("chatgpt") {
        return Err("Codex needs a ChatGPT sign-in. Run codex login and try again.".into());
    }
    let token = auth
        .auth_token
        .filter(|token| !token.is_empty() && token.bytes().all(|b| b.is_ascii_graphic()))
        .ok_or("Your ChatGPT sign-in expired. Run codex login and try again.")?;
    let (current_id, _) = server.account()?;
    if current_id != id {
        return Err("Your ChatGPT account changed. Please try again.".into());
    }
    Ok(Connection {
        account_id: id,
        token,
    })
}

pub async fn transcribe(audio: Vec<u8>) -> Result<String, String> {
    let credentials = tauri::async_runtime::spawn_blocking(|| connection(false))
        .await
        .map_err(|_| "Could not check Codex sign-in.")??;
    let client = reqwest::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not prepare ChatGPT transcription.")?;
    let send = |credentials: &Connection, wav: Vec<u8>| {
        let form = reqwest::multipart::Form::new().part(
            "file",
            reqwest::multipart::Part::bytes(wav)
                .file_name("audio.wav")
                .mime_str("audio/wav")
                .expect("static WAV mime type is valid"),
        );
        client
            .post(TRANSCRIPTION_URL)
            .bearer_auth(credentials.token.as_str())
            .header("ChatGPT-Account-Id", &credentials.account_id)
            .multipart(form)
    };
    let mut response = send(&credentials, audio.clone())
        .send()
        .await
        .map_err(|_| "ChatGPT transcription could not be reached. Check your connection.")?;
    if response.status() == reqwest::StatusCode::UNAUTHORIZED {
        let refreshed = tauri::async_runtime::spawn_blocking(|| connection(true))
            .await
            .map_err(|_| "Could not refresh Codex sign-in.")??;
        if refreshed.account_id != credentials.account_id {
            return Err("Your ChatGPT account changed. Try again.".into());
        }
        response = send(&refreshed, audio)
            .send()
            .await
            .map_err(|_| "ChatGPT transcription could not be reached. Check your connection.")?;
    }
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            401 => "ChatGPT sign-in expired. Run codex login and try again.".into(),
            403 | 404 | 410 => "ChatGPT transcription is unavailable for this account or has changed. Try an OpenAI-compatible provider.".into(),
            429 => "ChatGPT is rate limiting transcription. Try again later.".into(),
            413 => "ChatGPT rejected the audio size. Try a shorter recording.".into(),
            500..=599 => "ChatGPT transcription is temporarily unavailable.".into(),
            _ => "ChatGPT rejected the transcription request. Try an OpenAI-compatible provider.".into()
        });
    }
    let body = response
        .bytes()
        .await
        .map_err(|_| "Could not read ChatGPT transcription.")?;
    if body.len() > 65_536 {
        return Err("ChatGPT transcription response was too large.".into());
    }
    let data: Value =
        serde_json::from_slice(&body).map_err(|_| "ChatGPT returned an invalid transcript.")?;
    let text = data["text"].as_str().unwrap_or("").trim();
    if text.is_empty() || text.len() > 500 {
        return Err("ChatGPT returned no usable short transcript. Please try again.".into());
    }
    Ok(text.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_codex_workspace_and_keeps_token_out_of_status() {
        let account: AccountResponse = serde_json::from_str(r#"{
            "account":{"type":"chatgpt","email":"example@example.com"},
            "workspaceRouting":{"chatgptAccountId":"account-123","backendOrigin":"https://chatgpt.com","accountRoutingOverride":"NO_CONSTRAINT"}
        }"#).unwrap();
        assert_eq!(
            account.workspace_routing.unwrap().chatgpt_account_id,
            "account-123"
        );
        let reply: RpcReply<AuthStatus> = serde_json::from_str(
            r#"{
            "id": 2, "result":{"authMethod":"chatgpt","authToken":"example-token"}
        }"#,
        )
        .unwrap();
        assert_eq!(
            reply.result.unwrap().auth_token.unwrap().as_str(),
            "example-token"
        );
    }
}
