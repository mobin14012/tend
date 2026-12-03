use std::time::Duration;

use reqwest::{multipart, Url};
use serde::Deserialize;

const MAX_AUDIO_BYTES: usize = 12_000_000;

struct Provider {
    url: Url,
    model: String,
    api_key: Option<String>,
}

impl Provider {
    fn from_environment() -> Result<Self, String> {
        let url = std::env::var("SPEECH_TO_TEXT_URL")
            .map_err(|_| "Voice recognition is not configured. Set SPEECH_TO_TEXT_URL and SPEECH_TO_TEXT_MODEL before starting Tend.".to_string())?;
        let model = std::env::var("SPEECH_TO_TEXT_MODEL")
            .map_err(|_| "Set SPEECH_TO_TEXT_MODEL before starting Tend.".to_string())?;
        let url =
            Url::parse(&url).map_err(|_| "SPEECH_TO_TEXT_URL is not a valid URL.".to_string())?;
        let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
        if url.scheme() != "https" && !(url.scheme() == "http" && local) {
            return Err(
                "Use HTTPS for a remote speech provider (HTTP is allowed only on localhost)."
                    .to_string(),
            );
        }
        if model.trim().is_empty() || model.len() > 100 {
            return Err("SPEECH_TO_TEXT_MODEL must be a non-empty model name.".to_string());
        }
        Ok(Self {
            url,
            model,
            api_key: std::env::var("SPEECH_TO_TEXT_API_KEY")
                .ok()
                .filter(|key| !key.is_empty()),
        })
    }
}

#[derive(Deserialize)]
struct Transcript {
    text: String,
}

pub async fn transcribe(
    audio: Vec<u8>,
    language: Option<String>,
    prompt: Option<String>,
) -> Result<String, String> {
    let provider = Provider::from_environment()?;
    let prompt = prompt.or_else(|| std::env::var("SPEECH_TO_TEXT_PROMPT").ok());
    transcribe_with(provider, audio, language, prompt).await
}

pub fn check_configuration() -> Result<(), String> {
    Provider::from_environment().map(|_| ())
}

async fn transcribe_with(
    provider: Provider,
    audio: Vec<u8>,
    language: Option<String>,
    prompt: Option<String>,
) -> Result<String, String> {
    if audio.len() < 128
        || audio.len() > MAX_AUDIO_BYTES
        || !audio.starts_with(b"RIFF")
        || audio.get(8..12) != Some(&b"WAVE"[..])
    {
        return Err(
            "Recording must be a valid WAV file under 12 MB. Please record again.".to_string(),
        );
    }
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
                "Speech provider rejected the API key. Check SPEECH_TO_TEXT_API_KEY.".to_string()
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
    fn rejects_missing_configuration() {
        if std::env::var_os("SPEECH_TO_TEXT_URL").is_none() {
            assert!(Provider::from_environment()
                .err()
                .unwrap()
                .contains("not configured"));
        }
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
}
