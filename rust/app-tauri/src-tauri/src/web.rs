//! Accès au web avec les certificats de Windows.
//!
//! Un antivirus (Avast par exemple) peut remplacer le certificat des sites par le sien, connu de Windows seul :
//! avec une liste de certificats embarquée, toute connexion serait refusée.

use std::sync::{Arc, OnceLock};

pub fn agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        let b = ureq::AgentBuilder::new();
        match native_tls::TlsConnector::new() {
            Ok(tls) => b.tls_connector(Arc::new(tls)).build(),
            Err(_) => b.build(),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::agent;

    /// `cargo test -p graveocraft -- --ignored` : demande internet.
    #[test]
    #[ignore = "demande internet"]
    fn sites_reels_joignables() {
        for url in ["https://graveocraft.fe-be.fr/", "https://api.github.com/"] {
            let r = agent().get(url).timeout(std::time::Duration::from_secs(20)).call();
            assert!(!matches!(r, Err(ureq::Error::Transport(_))), "{url} : {r:?}");
        }
    }

    /// Le script refuse une simple lecture : la réponse prouve qu'il est en ligne, sans envoyer de rapport.
    #[test]
    #[ignore = "demande internet"]
    fn script_en_ligne() {
        let r = agent().get(&crate::rapport::adresse()).timeout(std::time::Duration::from_secs(20)).call();
        assert!(matches!(r, Err(ureq::Error::Status(405, _))), "{r:?}");
    }
}
