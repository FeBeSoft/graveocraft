//! Envoi du rapport de programmation à FeBe, sur un clic de l'utilisateur (bouton « Envoyer »).
//!
//! Le script du site le transmet par e-mail : aucun mot de passe dans l'application.

use serde_json::Value;
use std::time::Duration;

const ADRESSE: &str = "https://graveocraft.fe-be.fr/rapport.php";

/// Adresse du script ; une version de développement peut en viser une autre (`GC_RAPPORT_URL`).
pub fn adresse() -> String {
    if cfg!(debug_assertions) {
        if let Ok(u) = std::env::var("GC_RAPPORT_URL") {
            return u;
        }
    }
    ADRESSE.into()
}

/// Envoie `rapport` et rend le code du script : `envoye`, `deja`, `limite`, `lien`… `reseau` si le site ne répond pas.
pub fn envoyer(url: &str, rapport: Value) -> String {
    let r = crate::web::agent().post(url).set("X-GraveoCraft", "1").timeout(Duration::from_secs(20)).send_json(rapport);
    let r = match r {
        Ok(r) | Err(ureq::Error::Status(_, r)) => r,
        Err(_) => return "reseau".into(),
    };
    // une page qui n'est pas la réponse du script (site en panne, script absent) n'a pas de code
    r.into_json::<Value>().ok().and_then(|v| v["code"].as_str().map(str::to_owned)).unwrap_or_else(|| "reseau".into())
}

#[cfg(test)]
mod tests {
    use super::envoyer;
    use serde_json::json;
    use std::io::{Read, Write};

    /// Faux site : répond `reponse` à une demande et rend ce qu'il a reçu.
    fn site(reponse: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/rapport.php", l.local_addr().unwrap());
        let h = std::thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let (mut recu, mut b) = (Vec::new(), [0u8; 4096]);
            while !recu.ends_with(b"}") {
                let n = s.read(&mut b).unwrap();
                assert!(n > 0, "demande coupée");
                recu.extend_from_slice(&b[..n]);
            }
            s.write_all(reponse.as_bytes()).unwrap();
            String::from_utf8(recu).unwrap()
        });
        (url, h)
    }

    #[test]
    fn code_du_script_rendu_meme_en_cas_de_refus() {
        for (rep, code) in [
            ("HTTP/1.1 200 OK\r\nContent-Length: 27\r\n\r\n{\"ok\":true,\"code\":\"envoye\"}", "envoye"),
            ("HTTP/1.1 429 Trop\r\nContent-Length: 28\r\n\r\n{\"ok\":false,\"code\":\"limite\"}", "limite"),
            ("HTTP/1.1 404 Absent\r\nContent-Length: 6\r\n\r\n<html>", "reseau"),
        ] {
            let (url, h) = site(rep);
            assert_eq!(envoyer(&url, json!({ "v": 1 })), code);
            let recu = h.join().unwrap().to_lowercase();
            assert!(recu.contains("x-graveocraft: 1") && recu.contains("content-type: application/json"), "{recu}");
        }
    }

    #[test]
    fn site_injoignable() {
        assert_eq!(envoyer("http://127.0.0.1:1/rapport.php", json!({})), "reseau");
    }
}
