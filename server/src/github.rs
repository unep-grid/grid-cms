//! GitHub App web flow. Only the verified identity enters the editor session.
use axum::{
    Router,
    extract::{Query, State},
    http::{HeaderMap, HeaderValue, header},
    response::{IntoResponse, Redirect, Response},
    routing::get,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use reqwest::{Client, Url};
use ring::{
    aead, digest,
    rand::{SecureRandom, SystemRandom},
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    env,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use subtle::ConstantTimeEq;

const SESSION_SECONDS: u64 = 3600;
type Result<T> = std::result::Result<T, &'static str>;

pub struct Github {
    client: Client,
    client_id: String,
    client_secret: String,
    callback: String,
    team_url: String,
    token_url: String,
    user_url: String,
    key: aead::LessSafeKey,
}

fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0; N];
    SystemRandom::new()
        .fill(&mut bytes)
        .expect("OS randomness unavailable");
    bytes
}

fn required(name: &'static str) -> Result<String> {
    env::var(name)
        .ok()
        .filter(|v| !v.trim().is_empty())
        .ok_or(name)
}

impl Github {
    pub fn from_env(public: &str, session_secret: &str) -> Result<Self> {
        let org = required("GITHUB_ORG")?;
        let team = required("GITHUB_TEAM")?;
        if ![&org, &team].iter().all(|s| {
            s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        }) {
            return Err("Invalid GitHub organization or team slug");
        }
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .user_agent("unep-grid/grid-cms")
            .timeout(Duration::from_secs(10))
            .build()
            .map_err(|_| "GitHub client unavailable")?;
        Ok(Self {
            client,
            client_id: required("GITHUB_CLIENT_ID")?,
            client_secret: required("GITHUB_CLIENT_SECRET")?,
            callback: format!("{public}/auth/callback"),
            team_url: format!("https://api.github.com/orgs/{org}/teams/{team}/memberships"),
            token_url: "https://github.com/login/oauth/access_token".into(),
            user_url: "https://api.github.com/user".into(),
            key: session_key(session_secret),
        })
    }

    pub fn routes(self) -> Router {
        Router::new()
            .route("/auth/login", get(login))
            .route("/auth/callback", get(callback))
            .with_state(Arc::new(self))
    }

    fn cookie(&self, name: &str, value: &str, ttl: u64, same_site: &str) -> HeaderValue {
        let secure = if self.callback.starts_with("https:") {
            "; Secure"
        } else {
            ""
        };
        format!("{name}={value}; Path=/; Max-Age={ttl}; HttpOnly; SameSite={same_site}{secure}")
            .parse()
            .unwrap()
    }

    async fn exchange(&self, code: &str, verifier: &str) -> Result<String> {
        let token = self
            .client
            .post(&self.token_url)
            .header(header::ACCEPT, "application/json")
            .form(&[
                ("client_id", self.client_id.as_str()),
                ("client_secret", &self.client_secret),
                ("code", code),
                ("redirect_uri", &self.callback),
                ("code_verifier", verifier),
            ])
            .send()
            .await
            .map_err(|_| "unavailable")?;
        let token = read_json(token).await?;
        let bearer = token["access_token"]
            .as_str()
            .filter(|v| !v.is_empty())
            .ok_or("state")?;
        let user = read_json(
            self.client
                .get(&self.user_url)
                .bearer_auth(bearer)
                .send()
                .await
                .map_err(|_| "unavailable")?,
        )
        .await?;
        let login = user["login"]
            .as_str()
            .filter(|v| !v.is_empty() && v.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-'))
            .ok_or("unavailable")?;
        let id = user["id"].as_u64().ok_or("unavailable")?;
        let membership = self
            .client
            .get(format!("{}/{login}", self.team_url))
            .bearer_auth(bearer)
            .send()
            .await
            .map_err(|_| "unavailable")?;
        if membership.status() == reqwest::StatusCode::NOT_FOUND {
            return Err("forbidden");
        }
        if read_json(membership).await?["state"] != "active" {
            return Err("forbidden");
        }
        let name = user["name"]
            .as_str()
            .map(str::trim)
            .filter(|s| {
                !s.is_empty() && !s.contains(['<', '>']) && !s.chars().any(char::is_control)
            })
            .unwrap_or(login);
        let session = json!({"user":{"username":login,"name":name,"email":format!("{id}+{login}@users.noreply.github.com")},
            "exp": (SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs()+SESSION_SECONDS)*1000});
        let iv = random::<12>();
        let mut bytes = session.to_string().into_bytes();
        self.key
            .seal_in_place_append_tag(
                aead::Nonce::assume_unique_for_key(iv),
                aead::Aad::empty(),
                &mut bytes,
            )
            .map_err(|_| "unavailable")?;
        Ok(B64.encode([iv.as_slice(), &bytes].concat()))
    }
}

async fn read_json(response: reqwest::Response) -> Result<Value> {
    if !response.status().is_success() {
        return Err("unavailable");
    }
    response.json().await.map_err(|_| "unavailable")
}

// Same AES-GCM envelope as packages/server/src/session.ts. The worker
// receives a fresh key per process, never the GitHub client secret.
pub fn new_session_secret() -> String {
    B64.encode(random::<32>())
}
fn session_key(secret: &str) -> aead::LessSafeKey {
    let key = digest::digest(&digest::SHA256, secret.as_bytes());
    aead::LessSafeKey::new(aead::UnboundKey::new(&aead::AES_256_GCM, key.as_ref()).unwrap())
}

fn redirect(location: &str, cookie: HeaderValue) -> Response {
    let mut response = Redirect::to(location).into_response();
    let h = response.headers_mut();
    h.insert(header::SET_COOKIE, cookie);
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    response
}

async fn login(State(app): State<Arc<Github>>) -> Response {
    let state = B64.encode(random::<32>());
    let verifier = B64.encode(random::<32>());
    let challenge = B64.encode(digest::digest(&digest::SHA256, verifier.as_bytes()));
    let mut url = Url::parse("https://github.com/login/oauth/authorize").unwrap();
    url.query_pairs_mut().extend_pairs([
        ("client_id", app.client_id.as_str()),
        ("redirect_uri", &app.callback),
        ("state", &state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
    ]);
    redirect(
        url.as_str(),
        app.cookie("gridcms_github", &format!("{state}.{verifier}"), 600, "Lax"),
    )
}

async fn callback(
    State(app): State<Arc<Github>>,
    headers: HeaderMap,
    Query(params): Query<HashMap<String, String>>,
) -> Response {
    let cookie = headers
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .find_map(|s| s.trim().strip_prefix("gridcms_github="))
        .and_then(|s| s.split_once('.'));
    let result = match (cookie, params.get("state"), params.get("code")) {
        (Some((expected, verifier)), Some(state), Some(code))
            if expected.len() == 43
                && verifier.len() == 43
                && !code.is_empty()
                && bool::from(expected.as_bytes().ct_eq(state.as_bytes())) =>
        {
            app.exchange(code, verifier).await
        }
        _ => Err("state"),
    };
    let clear = app.cookie("gridcms_github", "", 0, "Lax");
    match result {
        Ok(value) => {
            let mut response = redirect("/", clear);
            response.headers_mut().append(
                header::SET_COOKIE,
                app.cookie("gridcms_session", &value, SESSION_SECONDS, "Strict"),
            );
            response
        }
        Err(reason) => redirect(&format!("/login?error={reason}"), clear),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::StatusCode, routing::post};

    fn fixture(base: &str) -> Github {
        Github {
            client: Client::new(),
            client_id: "test-id".into(),
            client_secret: "test-only".into(),
            callback: "https://cms.example.org/auth/callback".into(),
            token_url: format!("{base}/token"),
            user_url: format!("{base}/user"),
            team_url: format!("{base}/memberships"),
            key: session_key("test-only"),
        }
    }

    fn start(response: &Response) -> (HeaderMap, HashMap<String, String>) {
        let url = Url::parse(response.headers()[header::LOCATION].to_str().unwrap()).unwrap();
        let query: HashMap<String, String> = url.query_pairs().into_owned().collect();
        let cookie = response.headers()[header::SET_COOKIE].to_str().unwrap();
        assert!(cookie.contains("HttpOnly; SameSite=Lax; Secure"));
        let pair = cookie.split(';').next().unwrap();
        let verifier = pair.split_once('.').unwrap().1;
        assert_eq!(
            query["code_challenge"],
            B64.encode(digest::digest(&digest::SHA256, verifier.as_bytes()))
        );
        assert_eq!(query["code_challenge_method"], "S256");
        assert_eq!(
            query["redirect_uri"],
            "https://cms.example.org/auth/callback"
        );
        let mut headers = HeaderMap::new();
        headers.insert(header::COOKIE, pair.parse().unwrap());
        (
            headers,
            HashMap::from([
                ("code".into(), "test-code".into()),
                ("state".into(), query["state"].clone()),
            ]),
        )
    }

    #[tokio::test]
    async fn invalid_state_never_exchanges_a_code() {
        let app = Arc::new(fixture("https://invalid.invalid"));
        let (headers, mut params) = start(&login(State(app.clone())).await);
        params.insert("state".into(), "wrong".into());
        let response = callback(State(app), headers, Query(params)).await;
        assert_eq!(response.headers()[header::LOCATION], "/login?error=state");
        assert_eq!(
            response
                .headers()
                .get_all(header::SET_COOKIE)
                .iter()
                .count(),
            1
        );
    }

    #[tokio::test]
    async fn only_active_members_receive_worker_compatible_sessions() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let provider = Router::new()
            .route(
                "/token",
                post(|body: String| async move {
                    assert!(body.contains("code_verifier=") && body.contains("code=test-code"));
                    r#"{"access_token":"stub-user-token"}"#
                }),
            )
            .route(
                "/user",
                get(|headers: HeaderMap| async move {
                    assert_eq!(headers[header::AUTHORIZATION], "Bearer stub-user-token");
                    r#"{"login":"editor","id":123,"name":"Editor"}"#
                }),
            )
            .route(
                "/memberships/editor",
                get(|headers: HeaderMap| async move {
                    assert_eq!(headers[header::AUTHORIZATION], "Bearer stub-user-token");
                    r#"{"state":"active"}"#
                }),
            )
            .route(
                "/pending/editor",
                get(|| async { r#"{"state":"pending"}"# }),
            )
            .route(
                "/down/editor",
                get(|| async { StatusCode::SERVICE_UNAVAILABLE }),
            );
        let task = tokio::spawn(async move { axum::serve(listener, provider).await.unwrap() });
        for (path, location) in [
            ("pending", "/login?error=forbidden"),
            ("missing", "/login?error=forbidden"),
            ("down", "/login?error=unavailable"),
            ("memberships", "/"),
        ] {
            let mut app = fixture(&base);
            app.team_url = format!("{base}/{path}");
            let app = Arc::new(app);
            let (headers, params) = start(&login(State(app.clone())).await);
            let response = callback(State(app), headers, Query(params)).await;
            assert_eq!(response.headers()[header::LOCATION], location);
            let cookies: Vec<_> = response
                .headers()
                .get_all(header::SET_COOKIE)
                .iter()
                .collect();
            assert!(cookies[0].to_str().unwrap().contains("Max-Age=0"));
            if location != "/" {
                assert_eq!(cookies.len(), 1);
                continue;
            }
            let session = cookies[1].to_str().unwrap();
            assert!(session.contains("Max-Age=3600; HttpOnly; SameSite=Strict; Secure"));
            let value = session
                .split(';')
                .next()
                .unwrap()
                .strip_prefix("gridcms_session=")
                .unwrap();
            // Exercise the actual worker codec, including the expiration units.
            let status=std::process::Command::new("node").current_dir("..")
                .args(["--import","tsx","--input-type=module","-e",r#"
                  import {sealer} from "./packages/server/src/session.ts";
                  const session=await (await sealer("test-only")).unseal(process.argv[1]);
                  if(session?.user.username!=="editor" || session.user.email!=="123+editor@users.noreply.github.com" ||
                     session.exp<=Date.now() || session.exp>Date.now()+3600000 ||
                     JSON.stringify(session).includes("stub-user-token")) process.exit(1);
                "#,value]).status().unwrap();
            assert!(status.success());
        }
        task.abort();
    }
}
