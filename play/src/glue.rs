// SPDX-License-Identifier: AGPL-3.0-only
//! What the ported files ask of the program around them. PS5Upload also reaches a console through
//! Tailscale. Here there is only the home network, so every way is the console's own address.

pub mod events {
    pub fn console_host(addr: &str) -> String {
        let a = addr.trim();
        if let Some(rest) = a.strip_prefix('[') {
            return rest.split(']').next().unwrap_or(rest).to_string();
        }
        match a.split_once(':') {
            Some((host, port)) if !port.contains(':') => host.to_string(),
            _ => a.to_string(), // no port, or an IPv6 address
        }
    }
}

pub mod route {
    use std::net::SocketAddr;
    use std::time::Duration;
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Via {
        Lan,
    }
    impl Via {
        pub fn is_tailnet(&self) -> bool {
            false
        }
    }
    pub fn via(_host: &str) -> Via {
        Via::Lan
    }
    pub fn dial(_host: &str, _port: u16, _udp: bool) -> Option<SocketAddr> {
        None
    }
    pub fn home_failed(_host: &str, _what: &str) -> bool {
        false
    }
    pub fn wait_for(_host: &str, home: Duration, _away: Duration) -> Duration {
        home
    }
    pub fn way(_host: &str, _dialed: &str) -> &'static str {
        "the home network"
    }
}
