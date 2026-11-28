//! `portal healthcheck`: the container's probe.
//!
//! The runtime image has no curl or wget, and adding one only to probe a port
//! is a package to patch for no other reason. The binary is already there, so
//! it asks itself: a plain HTTP/1.1 `GET /api/health` over a std TCP socket,
//! exit 0 on a 200 and 1 on anything else.
//!
//! It runs before the config is read and before the database pool exists: a
//! probe must not need `DATABASE_URL`, and `/api/health` itself does not touch
//! the database, so a probe answers "the server is up" and nothing more.

use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream};
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(3);

/// Probes the server this container runs and returns the process exit code.
pub fn run() -> i32 {
    let bind = std::env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:3000".into());
    let addr = match probe_addr(&bind) {
        Some(a) => a,
        None => {
            eprintln!("healthcheck: BIND_ADDR '{bind}' is not an ip:port address");
            return 1;
        }
    };
    match probe(addr) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("healthcheck: {addr}: {e}");
            1
        }
    }
}

/// The address to connect to for a given bind address. A wildcard bind
/// (`0.0.0.0`, `::`) is not something to connect to, so it becomes the
/// loopback of the same family.
fn probe_addr(bind: &str) -> Option<SocketAddr> {
    let mut addr: SocketAddr = bind.parse().ok()?;
    if addr.ip().is_unspecified() {
        addr.set_ip(match addr.ip() {
            IpAddr::V4(_) => IpAddr::V4(Ipv4Addr::LOCALHOST),
            IpAddr::V6(_) => IpAddr::V6(Ipv6Addr::LOCALHOST),
        });
    }
    Some(addr)
}

fn probe(addr: SocketAddr) -> std::io::Result<()> {
    let mut stream = TcpStream::connect_timeout(&addr, TIMEOUT)?;
    stream.set_read_timeout(Some(TIMEOUT))?;
    stream.set_write_timeout(Some(TIMEOUT))?;
    write!(
        stream,
        "GET /api/health HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n"
    )?;
    // The status line is all that is needed; it comes first.
    let mut head = [0u8; 64];
    let n = stream.read(&mut head)?;
    if is_ok_status(&head[..n]) {
        Ok(())
    } else {
        let line = String::from_utf8_lossy(&head[..n]);
        let line = line.lines().next().unwrap_or("").to_owned();
        Err(std::io::Error::other(format!(
            "unexpected response '{line}'"
        )))
    }
}

fn is_ok_status(head: &[u8]) -> bool {
    head.starts_with(b"HTTP/1.1 200 ") || head.starts_with(b"HTTP/1.0 200 ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wildcard_bind_probes_loopback() {
        assert_eq!(probe_addr("0.0.0.0:3000"), "127.0.0.1:3000".parse().ok());
        assert_eq!(probe_addr("[::]:8080"), "[::1]:8080".parse().ok());
    }

    #[test]
    fn specific_bind_is_kept() {
        assert_eq!(probe_addr("10.0.0.5:3000"), "10.0.0.5:3000".parse().ok());
    }

    #[test]
    fn hostname_bind_is_rejected() {
        assert_eq!(probe_addr("localhost:3000"), None);
    }

    #[test]
    fn only_200_is_healthy() {
        assert!(is_ok_status(b"HTTP/1.1 200 OK\r\n"));
        assert!(!is_ok_status(b"HTTP/1.1 503 Service Unavailable\r\n"));
        assert!(!is_ok_status(b"HTTP/1.1 2000"));
        assert!(!is_ok_status(b""));
    }
}
