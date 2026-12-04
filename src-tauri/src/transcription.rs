use std::time::Duration;

use reqwest::{multipart, Url};
use serde::{Deserialize, Serialize};

use crate::{codex_voice, database::Store};

const MAX_AUDIO_BYTES: usize = 12_000_000;

pub struct Provider {
    url: Url,
    model: String,
    api_key: Option<String>,
}

impl Provider {
    fn validate(url: &str, model: &str, api_key: Option<String>) -> Result<Self, String> {
        let url = Url::parse(url).map_err(|_| "Enter a valid transcription URL.".to_string())?;
        let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
        if url.scheme() != "https" && !(url.scheme() == "http" && local) {
            return Err(
                "Use HTTPS for a remote speech provider (HTTP is allowed only on localhost)."
                    .to_string(),
            );
        }
        if url.username() != ""
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err("Use a provider URL without embedded credentials or query parameters. Enter the key separately.".to_string());
        }
        if model.trim().is_empty() || model.len() > 100 {
            return Err("Enter a model name under 100 characters.".to_string());
        }
        Ok(Self {
            url,
            model: model.trim().to_string(),
            api_key,
        })
    }

    pub fn resolve(store: &Store) -> Result<Self, String> {
        if let Ok(url) = std::env::var("SPEECH_TO_TEXT_URL") {
            let model = std::env::var("SPEECH_TO_TEXT_MODEL").map_err(|_| {
                "Set SPEECH_TO_TEXT_MODEL to use the environment-configured provider.".to_string()
            })?;
            return Self::validate(
                &url,
                &model,
                std::env::var("SPEECH_TO_TEXT_API_KEY")
                    .ok()
                    .filter(|key| !key.is_empty()),
            );
        }
        let (url, model) = store.voice_provider()?
            .ok_or_else(|| "Set up voice recognition in Tend first. Add a transcription URL and model to start speaking tasks.".to_string())?;
        Self::validate(&url, &model, read_saved_key()?)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatus {
    pub configured: bool,
    pub source: Option<&'static str>,
    pub url: Option<String>,
    pub model: Option<String>,
    pub has_key: bool,
    pub error: Option<String>,
    pub account: Option<String>,
}

pub async fn status(store: &Store) -> ProviderStatus {
    let environment = std::env::var_os("SPEECH_TO_TEXT_URL").is_some();
    if !environment && store.voice_source().ok().flatten().as_deref() != Some("saved") {
        let result = tauri::async_runtime::spawn_blocking(codex_voice::check_login).await;
        return match result {
            Ok(Ok(email)) => ProviderStatus {
                configured: true,
                source: Some("codex"),
                url: None,
                model: None,
                has_key: false,
                error: None,
                account: email,
            },
            other => ProviderStatus {
                configured: false,
                source: Some("codex"),
                url: None,
                model: None,
                has_key: false,
                account: None,
                error: Some(match other {
                    Ok(Err(message)) => message,
                    Err(_) => "Could not check Codex sign-in.".into(),
                    _ => unreachable!(),
                }),
            },
        };
    }
    match Provider::resolve(store) {
        Ok(provider) => ProviderStatus {
            configured: true,
            source: Some(if environment { "environment" } else { "saved" }),
            url: Some(provider.url.to_string()),
            model: Some(provider.model),
            has_key: provider.api_key.is_some(),
            error: None,
            account: None,
        },
        Err(error) => ProviderStatus {
            configured: false,
            source: None,
            url: None,
            model: None,
            has_key: false,
            error: Some(error),
            account: None,
        },
    }
}

fn credential_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new("app.tend.desktop.voice", "speech-to-text").map_err(|_| {
        "Windows Credential Manager is unavailable. The provider key was not saved.".to_string()
    })
}

fn read_saved_key() -> Result<Option<String>, String> {
    match credential_entry()?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => {
            Err("Could not read the saved speech key from Windows Credential Manager.".to_string())
        }
    }
}

pub async fn save_provider(
    store: &Store,
    url: &str,
    model: &str,
    api_key: Option<&str>,
    remove_key: bool,
) -> Result<ProviderStatus, String> {
    if api_key.is_some_and(|key| key.len() > 2_048) {
        return Err("The provider key is too long.".to_string());
    }
    if api_key.is_some_and(|key| !key.trim().is_empty()) && remove_key {
        return Err("Choose either a new key or remove the saved key.".to_string());
    }
    let url = url.trim();
    let model = model.trim();
    Provider::validate(url, model, None)?;
    if remove_key {
        match credential_entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(_) => return Err("Could not remove the saved provider key.".to_string()),
        }
    } else if let Some(key) = api_key.filter(|value| !value.trim().is_empty()) {
        credential_entry()?.set_password(key.trim()).map_err(|_| {
            "Could not save the provider key in Windows Credential Manager.".to_string()
        })?;
    }
    store.set_voice_provider(url, model)?;
    Ok(status(store).await)
}

pub async fn remove_provider(store: &Store) -> Result<ProviderStatus, String> {
    match credential_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {}
        Err(_) => {
            return Err(
                "Could not remove the provider key from Windows Credential Manager.".to_string(),
            )
        }
    }
    store.clear_voice_provider()?;
    Ok(status(store).await)
}

pub async fn transcribe_codex(audio: Vec<u8>) -> Result<String, String> {
    validate_audio(&audio)?;
    codex_voice::transcribe(audio).await
}

fn validate_audio(audio: &[u8]) -> Result<(), String> {
    if audio.len() < 128
        || audio.len() > MAX_AUDIO_BYTES
        || !audio.starts_with(b"RIFF")
        || audio.get(8..12) != Some(&b"WAVE"[..])
    {
        return Err("Recording must be a valid WAV file under 12 MB. Please record again.".into());
    }
    Ok(())
}

#[derive(Deserialize)]
struct Transcript {
    text: String,
}

pub async fn transcribe(
    provider: Provider,
    audio: Vec<u8>,
    language: Option<String>,
    prompt: Option<String>,
) -> Result<String, String> {
    let prompt = prompt.or_else(|| std::env::var("SPEECH_TO_TEXT_PROMPT").ok());
    transcribe_with(provider, audio, language, prompt).await
}

async fn transcribe_with(
    provider: Provider,
    audio: Vec<u8>,
    language: Option<String>,
    prompt: Option<String>,
) -> Result<String, String> {
    validate_audio(&audio)?;
    if language
        .as_ref()
        .is_some_and(|value| !matches!(value.as_str(), "en" | "bn"))
    {
        return Err("Choose Auto Detect, English, or Bangla.".to_string());
    }
    if prompt.as_ref().is_some_and(|value| value.len() > 500) {
        return Err("Vocabulary hints must be shorter than 500 characters.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|_| "Could not initialize speech recognition.".to_string())?;
    let mut form = multipart::Form::new()
        .part(
            "file",
            multipart::Part::bytes(audio)
                .file_name("command.wav")
                .mime_str("audio/wav")
                .map_err(|_| "Could not prepare the audio upload.".to_string())?,
        )
        .text("model", provider.model);
    if let Some(language) = language {
        form = form.text("language", language);
    }
    if let Some(prompt) = prompt.filter(|value| !value.trim().is_empty()) {
        form = form.text("prompt", prompt);
    }
    let mut request = client.post(provider.url).multipart(form);
    if let Some(key) = provider.api_key {
        request = request.bearer_auth(key);
    }
    let response = request.send().await.map_err(|error| {
        if error.is_timeout() {
            "Speech recognition timed out. Try again.".to_string()
        } else {
            "Could not reach the speech provider. Check the URL and your connection.".to_string()
        }
    })?;
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            401 | 403 => {
                "Speech provider rejected the API key. Check the key in voice setup.".to_string()
            }
            413 => "The speech provider rejected the recording size. Try a shorter command."
                .to_string(),
            _ => format!(
                "Speech provider returned HTTP {}. Please try again.",
                response.status().as_u16()
            ),
        });
    }
    let body = response
        .bytes()
        .await
        .map_err(|_| "Could not read the speech provider response.".to_string())?;
    if body.len() > 65_536 {
        return Err("Speech provider response was too large.".to_string());
    }
    let transcript: Transcript = serde_json::from_slice(&body).map_err(|_| {
        "Speech provider returned invalid JSON instead of a transcript.".to_string()
    })?;
    let text = transcript.text.trim();
    if text.is_empty() {
        return Err("No speech was recognized. Please try again.".to_string());
    }
    if text.len() > 500 {
        return Err("The transcript is too long for a task command.".to_string());
    }
    Ok(text.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        thread,
    };

    fn mock(status: &str, body: &str) -> Provider {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = Url::parse(&format!(
            "http://{}/v1/audio/transcriptions",
            listener.local_addr().unwrap()
        ))
        .unwrap();
        let status = status.to_string();
        let body = body.to_string();
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut bytes = vec![0; 16_384];
            let count = stream.read(&mut bytes).unwrap();
            assert!(String::from_utf8_lossy(&bytes[..count]).contains("multipart/form-data"));
            let answer = format!(
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(answer.as_bytes()).unwrap();
        });
        Provider {
            url,
            model: "test-model".into(),
            api_key: Some("test-only".into()),
        }
    }

    fn wav() -> Vec<u8> {
        let mut data = b"RIFF".to_vec();
        data.extend([0; 4]);
        data.extend(b"WAVE");
        data.resize(256, 0);
        data
    }

    #[test]
    fn handles_provider_success_and_failures() {
        tauri::async_runtime::block_on(async {
            let text = transcribe_with(
                mock("200 OK", r#"{"text":"Add milk to today"}"#),
                wav(),
                None,
                None,
            )
            .await
            .unwrap();
            assert_eq!(text, "Add milk to today");
            for (status, body, message) in [
                ("200 OK", r#"{"text":"  "}"#, "No speech"),
                ("200 OK", "not json", "invalid JSON"),
                ("401 Unauthorized", "bad key", "API key"),
            ] {
                let error = transcribe_with(mock(status, body), wav(), None, None)
                    .await
                    .unwrap_err();
                assert!(error.contains(message), "{error}");
                assert!(!error.contains("test-only"));
            }
        });
    }

    #[test]
    fn rejects_invalid_configuration() {
        assert!(Provider::validate("http://example.com/audio", "test", None).is_err());
        assert!(Provider::validate("http://127.0.0.1:9239/audio", "", None).is_err());
        assert!(Provider::validate("https://user:secret@example.com/audio", "test", None).is_err());
        assert!(Provider::validate("https://example.com/audio?key=secret", "test", None).is_err());
    }

    #[test]
    fn rejects_invalid_audio_before_network() {
        let provider = Provider {
            url: Url::parse("http://127.0.0.1:1/v1/audio/transcriptions").unwrap(),
            model: "test".into(),
            api_key: None,
        };
        let error =
            tauri::async_runtime::block_on(transcribe_with(provider, vec![0; 256], None, None))
                .unwrap_err();
        assert!(error.contains("WAV"));
    }

    #[test]
    fn reports_unavailable_provider_without_leaking_key() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        let provider = Provider {
            url: Url::parse(&format!("http://{address}/v1/audio/transcriptions")).unwrap(),
            model: "test".into(),
            api_key: Some("do-not-leak-this".into()),
        };
        let error = tauri::async_runtime::block_on(transcribe_with(provider, wav(), None, None))
            .unwrap_err();
        assert!(error.contains("Could not reach"));
        assert!(!error.contains("do-not-leak-this"));
    }

    #[cfg(windows)]
    #[test]
    fn windows_credential_manager_keeps_secret_out_of_status() {
        let entry = keyring::Entry::new(
            &format!("app.tend.desktop.test.{}", uuid::Uuid::new_v4()),
            "test-transcription",
        )
        .unwrap();
        entry.set_password("test-secret-never-serialize").unwrap();
        assert_eq!(entry.get_password().unwrap(), "test-secret-never-serialize");
        let visible = serde_json::to_string(&ProviderStatus {
            configured: true,
            source: Some("saved"),
            url: Some("https://example.com/audio".into()),
            model: Some("test".into()),
            has_key: true,
            error: None,
            account: None,
        })
        .unwrap();
        assert!(!visible.contains("test-secret"));
        entry.delete_credential().unwrap();
    }
}
