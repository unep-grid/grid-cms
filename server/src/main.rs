//! Staging backend. Only Axum listens on the pod network. The editor's
//! Git, rendering and media operations stay together in a loopback worker.
mod github;
use axum::{
    Router,
    body::Body,
    extract::{Request, State},
    http::{HeaderValue, StatusCode, Uri, header},
    response::{IntoResponse, Response},
    routing::get,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use hyper_util::{
    client::legacy::{Client, connect::HttpConnector},
    rt::TokioExecutor,
};
use std::{env, path::PathBuf, sync::Arc, time::Duration};
use subtle::ConstantTimeEq;
use tokio::{
    net::TcpListener,
    process::Command,
    signal::unix::{SignalKind, signal},
};
use tower_http::services::ServeDir;

struct Backend {
    client: Client<HttpConnector, Body>,
    authorization: Option<String>,
    site: PathBuf,
}

fn authorized(req: &Request, expected: &str) -> bool {
    req.headers()
        .get(header::AUTHORIZATION)
        .is_some_and(|value| bool::from(expected.as_bytes().ct_eq(value.as_bytes())))
}

async fn editor(State(backend): State<Arc<Backend>>, req: Request) -> Response {
    if backend
        .authorization
        .as_deref()
        .is_some_and(|value| !authorized(&req, value))
    {
        return (
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, "Basic realm=\"GridCMS staging\"")],
        )
            .into_response();
    }
    let mut response = forward(&backend, req, true).await;
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    response
}

// Forward only the headers the application uses. In particular, never send
// the staging password to Node or accept client-supplied forwarding headers.
async fn forward(backend: &Backend, req: Request, editor: bool) -> Response {
    let (parts, body) = req.into_parts();
    let path = parts.uri.path_and_query().map_or("/", |p| p.as_str());
    let mut request = Request::new(body);
    *request.method_mut() = parts.method;
    let Ok(uri) = format!("http://127.0.0.1:8787{path}").parse::<Uri>() else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    *request.uri_mut() = uri;
    if editor {
        for name in [
            "cookie",
            "x-gridcms",
            "content-type",
            "content-length",
            "accept",
        ] {
            if let Some(value) = parts.headers.get(name) {
                request.headers_mut().insert(name, value.clone());
            }
        }
    }
    match tokio::time::timeout(Duration::from_secs(120), backend.client.request(request)).await {
        Ok(Ok(response)) => {
            let mut response = response.map(Body::new);
            for name in ["connection", "keep-alive", "transfer-encoding"] {
                response.headers_mut().remove(name);
            }
            response
        }
        Ok(Err(_)) => StatusCode::BAD_GATEWAY.into_response(),
        Err(_) => StatusCode::GATEWAY_TIMEOUT.into_response(),
    }
}

async fn media(State(backend): State<Arc<Backend>>, req: Request) -> Response {
    let key = req.uri().path().trim_start_matches("/media/");
    if !key.starts_with(|c: char| c.is_ascii_alphanumeric())
        || !key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-'))
    {
        return StatusCode::NOT_FOUND.into_response();
    }
    forward(&backend, req, false).await
}

async fn ready(State(backend): State<Arc<Backend>>) -> StatusCode {
    if !backend.site.join("index.html").is_file() {
        return StatusCode::SERVICE_UNAVAILABLE;
    }
    let req = Request::get("/health").body(Body::empty()).unwrap();
    forward(&backend, req, false).await.status()
}

fn origin(url: &str) -> Option<String> {
    let uri = url.parse::<Uri>().ok()?;
    let authority = uri.authority()?.as_str();
    let scheme = uri.scheme_str()?;
    if !(scheme == "https" || (scheme == "http" && uri.host()? == "localhost"))
        || authority.contains('@')
        || url != format!("{scheme}://{authority}")
    {
        return None;
    }
    Some(format!(
        "{scheme}://{}:{}",
        uri.host()?.to_ascii_lowercase(),
        uri.port_u16()
            .unwrap_or(if scheme == "https" { 443 } else { 80 })
    ))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let public = env::var("PUBLIC_URL")?;
    let site = env::var("SITE_URL")?;
    if origin(&public).is_none() || origin(&site).is_none() || origin(&public) == origin(&site) {
        return Err("PUBLIC_URL and SITE_URL must be distinct HTTPS origins (HTTP on localhost only), without trailing slash".into());
    }
    let mode = env::var("GRIDCMS_MODE")?;
    let secret = github::new_session_secret();
    let (authorization, auth_routes) = match mode.as_str() {
        "github" => (None, github::Github::from_env(&public, &secret)?.routes()),
        "mock" => {
            let password = env::var("STAGING_PASSWORD")?;
            if password.trim().len() < 20 {
                return Err("STAGING_PASSWORD requires at least 20 characters".into());
            }
            (
                Some(format!(
                    "Basic {}",
                    STANDARD.encode(format!("gridcms:{password}"))
                )),
                Router::new(),
            )
        }
        _ => return Err("GRIDCMS_MODE must be github or mock".into()),
    };
    let data = PathBuf::from(env::var("DATA_DIR").unwrap_or_else(|_| ".data".into()));
    let backend = Arc::new(Backend {
        client: Client::builder(TokioExecutor::new()).build_http(),
        authorization,
        site: data.join("site-dist"),
    });
    let cms = Router::new()
        .route("/livez", get(|| async { StatusCode::OK }))
        .route("/readyz", get(ready))
        .fallback(editor)
        .with_state(backend.clone())
        .merge(auth_routes);
    let site = Router::new()
        .route("/media/{key}", get(media))
        .fallback_service(ServeDir::new(&backend.site))
        .with_state(backend);
    let cms_listener = TcpListener::bind("0.0.0.0:8080").await?;
    let site_listener = TcpListener::bind("0.0.0.0:8081").await?;
    let mut term = signal(SignalKind::terminate())?;
    let mut worker = Command::new("node")
        .args(["--import", "tsx", "packages/server/src/main.ts"])
        .env_remove("STAGING_PASSWORD")
        .env("GRIDCMS_WORKER", "1")
        .env_remove("GITHUB_CLIENT_SECRET")
        .env("SESSION_SECRET", secret)
        .env("GRIDCMS_MODE", mode)
        .env("PORT", "8787")
        .env("CMS_DIST", "packages/cms/dist")
        .kill_on_drop(true)
        .spawn()?;
    tokio::select! {
        result = axum::serve(cms_listener,cms) => result?,
        result = axum::serve(site_listener,site) => result?,
        status = worker.wait() => return Err(format!("Node worker stopped: {}", status?).into()),
        _ = term.recv() => (),
        _ = tokio::signal::ctrl_c() => (),
    }
    worker.kill().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_origins() {
        assert_eq!(
            origin("https://example.org"),
            origin("https://EXAMPLE.org:443")
        );
        assert!(origin("http://localhost:8080").is_some());
        for invalid in [
            "http://example.org",
            "https://example.org/",
            "https://",
            "http://localhost:8080/app",
        ] {
            assert_eq!(origin(invalid), None);
        }
    }
    #[test]
    fn staging_requires_exact_credentials() {
        let mut req = Request::new(Body::empty());
        assert!(!authorized(&req, "Basic expected"));
        req.headers_mut().insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Basic invalid"),
        );
        assert!(!authorized(&req, "Basic expected"));
        assert!(authorized(&req, "Basic invalid"));
    }
}
