//! GitHub OAuth Device Flow + GraphQL profile/contributions fetcher.
//! Uses system `curl` via a hidden process so `Cargo.toml` needs zero TLS/HTTP crate bloat.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::Write;
use std::process::{Command, Stdio};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn hidden_command(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubDeviceStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubPollResult {
    pub status: String, // "pending" | "slow_down" | "authorized" | "expired" | "denied" | "error"
    pub access_token: Option<String>,
    pub interval: Option<u64>,
    pub message: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GitHubContributionDay {
    pub date: String,
    pub count: u32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GitHubProfile {
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: String,
    pub bio: Option<String>,
    pub url: String,
    pub followers: u32,
    pub following: u32,
    pub public_repos: u32,
    pub total_contributions: u32,
    pub total_commits: u32,
    pub total_prs: u32,
    pub total_issues: u32,
    pub weeks: Vec<Vec<GitHubContributionDay>>,
}

fn parse_github_response(stdout: &str) -> Result<Value, String> {
    if let Ok(val) = serde_json::from_str::<Value>(stdout) {
        return Ok(val);
    }
    // Fallback if GitHub responds with `application/x-www-form-urlencoded` (e.g. access_token=...&error=...)
    let mut map = serde_json::Map::new();
    for pair in stdout.trim().split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            map.insert(k.to_string(), Value::String(v.replace('+', " ")));
        }
    }
    if map.contains_key("access_token") || map.contains_key("error") || map.contains_key("device_code") {
        return Ok(Value::Object(map));
    }
    Err(format!(
        "Unexpected response from GitHub: {}",
        stdout.trim().chars().take(160).collect::<String>()
    ))
}

fn escape_curl_config_value(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\0' => {}
            _ => out.push(ch),
        }
    }
    out
}

fn curl_post_json(url: &str, body: &str, bearer: Option<&str>) -> Result<Value, String> {
    if !(url.starts_with("https://github.com/") || url.starts_with("https://api.github.com/"))
        || url.contains('\r')
        || url.contains('\n')
        || url.contains('\0')
    {
        return Err("Refusing request to unexpected GitHub endpoint.".to_string());
    }

    let mut config = String::from(
        "header = \"Accept: application/json\"\n\
         header = \"Content-Type: application/json\"\n\
         header = \"User-Agent: MindForge-IDE\"\n",
    );
    if let Some(tok) = bearer {
        if tok.contains('\r') || tok.contains('\n') || tok.contains('\0') {
            return Err("Invalid GitHub authorization token format.".to_string());
        }
        config.push_str(&format!(
            "header = \"Authorization: Bearer {}\"\n",
            escape_curl_config_value(tok)
        ));
    }
    config.push_str(&format!("data-raw = \"{}\"\n", escape_curl_config_value(body)));

    let mut cmd = hidden_command("curl");
    cmd.args([
        "-sS",
        "--max-time",
        "20",
        "-X",
        "POST",
        "--config",
        "-",
        url,
    ])
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to invoke curl: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(config.as_bytes())
            .map_err(|e| format!("Failed to pass request config to curl: {e}"))?;
    }
    let out = child
        .wait_with_output()
        .map_err(|e| format!("Failed waiting for curl: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    if !out.status.success() && stdout.trim().is_empty() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Network request to GitHub failed".to_string()
        } else {
            stderr
        });
    }
    parse_github_response(&stdout)
}

#[tauri::command]
pub async fn github_device_start(client_id: String) -> Result<GitHubDeviceStart, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let payload = json!({
            "client_id": client_id.trim(),
            "scope": "read:user"
        })
        .to_string();
        let data = curl_post_json("https://github.com/login/device/code", &payload, None)?;
        if let Some(err) = data.get("error_description").and_then(|v| v.as_str()) {
            return Err(err.to_string());
        }
        let device_code = data
            .get("device_code")
            .and_then(|v| v.as_str())
            .ok_or("GitHub did not return a device_code")?
            .to_string();
        let user_code = data
            .get("user_code")
            .and_then(|v| v.as_str())
            .ok_or("GitHub did not return a user_code")?
            .to_string();
        let verification_uri = data
            .get("verification_uri")
            .and_then(|v| v.as_str())
            .unwrap_or("https://github.com/login/device")
            .to_string();
        let expires_in = data.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(900);
        let interval = data.get("interval").and_then(|v| v.as_u64()).unwrap_or(5);
        Ok(GitHubDeviceStart {
            device_code,
            user_code,
            verification_uri,
            expires_in,
            interval,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn github_device_poll(
    client_id: String,
    device_code: String,
) -> Result<GitHubPollResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let payload = json!({
            "client_id": client_id.trim(),
            "device_code": device_code.trim(),
            "grant_type": "urn:ietf:params:oauth:grant-type:device_code"
        })
        .to_string();
        let data = curl_post_json("https://github.com/login/oauth/access_token", &payload, None)?;
        if let Some(token) = data.get("access_token").and_then(|v| v.as_str()) {
            return Ok(GitHubPollResult {
                status: "authorized".to_string(),
                access_token: Some(token.to_string()),
                interval: None,
                message: None,
            });
        }
        let err = data
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown_error");
        let desc = data
            .get("error_description")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let status = match err {
            "authorization_pending" => "pending",
            "slow_down" => "slow_down",
            "expired_token" => "expired",
            "access_denied" => "denied",
            _ => "error",
        };
        Ok(GitHubPollResult {
            status: status.to_string(),
            access_token: None,
            interval: data.get("interval").and_then(|v| v.as_u64()),
            message: desc,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn github_try_gh_cli_token() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let Ok(out) = hidden_command("gh").args(["auth", "token"]).output() else {
            return Ok(None);
        };
        if !out.status.success() {
            return Ok(None);
        }
        let tok = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if tok.is_empty() {
            Ok(None)
        } else {
            Ok(Some(tok))
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GitHubRepo {
    pub name: String,
    pub description: Option<String>,
    pub url: String,
    pub language: Option<String>,
    pub language_color: Option<String>,
    pub stars: u32,
    pub forks: u32,
    pub updated_at: String,
    pub is_private: bool,
}

#[tauri::command]
pub async fn github_list_repos(access_token: String) -> Result<Vec<GitHubRepo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let query = r#"query {
  viewer {
    repositories(first: 30, orderBy: { field: UPDATED_AT, direction: DESC }, ownerAffiliations: [OWNER]) {
      nodes {
        name
        description
        url
        stargazerCount
        forkCount
        updatedAt
        isPrivate
        primaryLanguage { name color }
      }
    }
  }
}"#;
        let payload = json!({ "query": query }).to_string();
        let data = curl_post_json(
            "https://api.github.com/graphql",
            &payload,
            Some(access_token.trim()),
        )?;
        if let Some(msg) = data.get("message").and_then(|v| v.as_str()) {
            return Err(msg.to_string());
        }
        let nodes = data
            .get("data")
            .and_then(|d| d.get("viewer"))
            .and_then(|v| v.get("repositories"))
            .and_then(|r| r.get("nodes"))
            .and_then(|n| n.as_array())
            .cloned()
            .unwrap_or_default();

        let repos = nodes
            .into_iter()
            .filter_map(|n| {
                let name = n.get("name").and_then(|v| v.as_str())?.to_string();
                let url = n.get("url").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let prim = n.get("primaryLanguage");
                Some(GitHubRepo {
                    name,
                    description: n.get("description").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    url,
                    language: prim.and_then(|p| p.get("name")).and_then(|v| v.as_str()).map(|s| s.to_string()),
                    language_color: prim.and_then(|p| p.get("color")).and_then(|v| v.as_str()).map(|s| s.to_string()),
                    stars: n.get("stargazerCount").and_then(|v| v.as_u64()).unwrap_or(0) as u32,
                    forks: n.get("forkCount").and_then(|v| v.as_u64()).unwrap_or(0) as u32,
                    updated_at: n.get("updatedAt").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    is_private: n.get("isPrivate").and_then(|v| v.as_bool()).unwrap_or(false),
                })
            })
            .collect();
        Ok(repos)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn github_fetch_profile(access_token: String) -> Result<GitHubProfile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let query = r#"query {
  viewer {
    login
    name
    avatarUrl
    bio
    url
    followers { totalCount }
    following { totalCount }
    repositories(privacy: PUBLIC) { totalCount }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
          }
        }
      }
    }
  }
}"#;
        let payload = json!({ "query": query }).to_string();
        let data = curl_post_json(
            "https://api.github.com/graphql",
            &payload,
            Some(access_token.trim()),
        )?;
        if let Some(msg) = data.get("message").and_then(|v| v.as_str()) {
            return Err(msg.to_string());
        }
        if let Some(errs) = data.get("errors").and_then(|v| v.as_array()) {
            if let Some(first) = errs.first().and_then(|e| e.get("message")).and_then(|v| v.as_str()) {
                return Err(first.to_string());
            }
        }
        let viewer = data
            .get("data")
            .and_then(|d| d.get("viewer"))
            .ok_or("Missing viewer profile in GitHub response")?;
        let contrib = viewer.get("contributionsCollection");
        let calendar = contrib.and_then(|c| c.get("contributionCalendar"));

        let mut weeks: Vec<Vec<GitHubContributionDay>> = Vec::new();
        if let Some(raw_weeks) = calendar
            .and_then(|c| c.get("weeks"))
            .and_then(|w| w.as_array())
        {
            for wk in raw_weeks {
                let mut days_out = Vec::new();
                if let Some(raw_days) = wk.get("contributionDays").and_then(|d| d.as_array()) {
                    for d in raw_days {
                        let date = d
                            .get("date")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        let count = d
                            .get("contributionCount")
                            .and_then(|v| v.as_u64())
                            .unwrap_or(0) as u32;
                        if !date.is_empty() {
                            days_out.push(GitHubContributionDay { date, count });
                        }
                    }
                }
                weeks.push(days_out);
            }
        }

        Ok(GitHubProfile {
            login: viewer
                .get("login")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            name: viewer
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            avatar_url: viewer
                .get("avatarUrl")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            bio: viewer
                .get("bio")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            url: viewer
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or("https://github.com")
                .to_string(),
            followers: viewer
                .get("followers")
                .and_then(|f| f.get("totalCount"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32,
            following: viewer
                .get("following")
                .and_then(|f| f.get("totalCount"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32,
            public_repos: viewer
                .get("repositories")
                .and_then(|r| r.get("totalCount"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32,
            total_contributions: calendar
                .and_then(|c| c.get("totalContributions"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32,
            total_commits: contrib
                .and_then(|c| c.get("totalCommitContributions"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32,
            total_prs: contrib
                .and_then(|c| c.get("totalPullRequestContributions"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32,
            total_issues: contrib
                .and_then(|c| c.get("totalIssueContributions"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32,
            weeks,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}
