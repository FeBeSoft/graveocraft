use logigal::langage::{analyse, Diag, Gravite, Mode};
use logigal::Atelier;

fn diags(t: &str) -> Vec<Diag> {
    analyse(t, &mut Default::default()).diag
}
fn dit(t: &str, l: usize, morceau: &str) {
    let d = diags(t);
    assert!(d.iter().any(|d| d.l == l && (d.msg.contains(morceau) || d.aide.contains(morceau))), "« {morceau} » attendu ligne {l}, reçu {d:#?}");
}

#[test]
fn exemples() {
    for (langue, l) in [("fr", logigal::EXEMPLES_FR), ("en", logigal::EXEMPLES_EN)] {
        for (i, (nom, t)) in l.iter().enumerate() {
            let mut a = Atelier::default();
            let (n, r) = { let b = a.analyse(t); (b.analyse.diag.clone(), b.essais.iter().map(|e| (e.l, e.bon, e.faux.clone())).collect::<Vec<_>>()) };
            if i == 5 {
                assert_eq!(n.iter().filter(|d| d.grave == Gravite::Erreur).count(), 5, "{langue} {nom} {n:#?}");
                assert!(a.jed().is_err());
            } else {
                assert!(n.is_empty(), "{langue} {nom} {n:#?}");
                assert!(!r.is_empty() && r.iter().all(|r| r.1), "{langue} {nom} {r:?}");
                a.jed().unwrap();
            }
        }
    }
}

#[test]
fn fautes_expliquees() {
    dit("puce 16V8\nbroche 2 = A\nbroche 10 = B", 2, "La broche 10 est la masse");
    dit("puce 16V8\nbroche 2, 3 = A", 1, "2 broches mais 1 nom");
    dit("puce 74LS00", 0, "n'est pas dans la liste");
    dit("puce 16V8\nbroche 2 = ALPHA\nbroche 19 = S\nS = ALPHE", 3, "Voulais-tu écrire « ALPHA »");
    dit("puce 16V8\nbroche 2 = A\nA = 1", 2, "toujours une entrée");
    dit("puce 16V8\nbroche 2 = A\nbroche 12 = S\nbroche 13 = T\nS = A\nT = S", 2, "ne peut pas être relu");
    dit("puce 16V8\nbroche 2 = A\nbroche 12 = S\nS = (A", 3, "Il manque « ) » à la fin");
    dit("puce 16V8\nbroche 2 = A\nbroche 12 = S\nS = A @ A", 3, "Le signe « @ »");
    dit("puce 16V8\nbroche 2..5 = A3..A0\ngroupe g = A3..A0\nbroche 12 = S\nS = g = 16", 4, "0xF au plus");
    dit("puce 16V8\nbroche 2..4 = A7..A5\ngroupe g = A7..A5\nbroche 12 = S\nS = g dans 0x10..0x3F", 4, "entre deux pas");
    dit("puce 16V8\nbroche 1 = A\nbroche 12 = S\nS := A", 1, "sert d'horloge");
    dit("puce 16V8\nbroche 2 = A\nbroche 12 = S\nS := A\nS.raz = A", 4, "pas de remise commandée");
    dit("puce 16V8\nbroche 2 = A\nbroche 12 = S\nS := A\nS.valide = A", 4, "la broche 11 qui valide");
    dit("puce 16V8\nbroche 2 = A\nbroche 12 = S\nS = A\nS.raz = A", 4, "n'a pas de mémoire");
    dit("puce 16V8\nbroche 2 = A\nbroche 12 = S\nS = A\nS.vlide = A", 4, "n'existe pas");
    dit("puce 20RA10\nbroche 2 = A\nbroche 14 = S\nS := A", 3, "n'a pas d'horloge");
    dit("puce 22V10\nbroche 2 = A\nbroche 14, 15 = S, T\nS := A\nT := A\nS.raz = A", 4, "toutes les mémoires");
    dit("puce 22V10\nbroche 2, 3 = A, B\nbroche 14 = S\nS = A\nS.valide = A ou B", 4, "un seul terme");
    dit("puce 22V10\nbroche 2 = A\nbroche 14 = S\nS = A\nessai A=1", 4, "ne vérifie rien");
    dit("puce 22V10\nbroche 2 = A\nbroche 14 = S\nS = A\nessai A=1 -> A=1", 4, "n'est pas une sortie");
    dit("puce 16V8\nbroche 2 = A\nbroche 12 = S\ntable A -> S\n 0 -> 1", 3, "1 cas de la table");
    dit("broche 2 = A", 0, "Aucune ligne « puce »");
    assert!(diags("").iter().all(|d| d.grave == Gravite::Avis));
}

#[test]
fn positions_en_utf16() {
    // é compte pour un, 𝄞 pour deux
    let d = diags("puce 16V8\nbroche 2 = É\nbroche 12 = S\nS = É et ZUT # 𝄞");
    assert_eq!((d[0].l, d[0].c, d[0].n), (3, 9, 3));
}

#[test]
fn mots_anglais_restent_des_noms() {
    // un signal peut s'appeler RESET, TEST, PIN ou CLOCK
    let d = diags("chip 22V10\npin 2..5 = RESET, TEST, PIN, CLOCK\npin 14 = CHIP\nCHIP = RESET and TEST and PIN and CLOCK\ntest RESET TEST PIN CLOCK -> CHIP");
    assert!(d.is_empty(), "{d:#?}");
}

#[test]
fn modes() {
    let m = |t: &str| analyse(&format!("puce 16V8\nbroche 2 = A\nbroche 13, 14 = S, T\n{t}"), &mut Default::default()).mode;
    assert_eq!(m("S = A"), Mode::Simple);
    assert_eq!(m("S = A\nT = S"), Mode::Complexe);
    assert_eq!(m("S = A\nS.valide = A"), Mode::Complexe);
    assert_eq!(m("S := A"), Mode::Registre);
}

/// Rien de ce qu'on tape ne doit faire tomber l'analyse, même coupé au milieu.
#[test]
fn texte_coupe_n_importe_ou() {
    for (_, t) in logigal::EXEMPLES_FR {
        let mut a = Atelier::default();
        for i in (0..t.len()).filter(|i| t.is_char_boundary(*i)) {
            a.analyse(&t[..i]);
            let _ = a.jed();
        }
        for i in (0..t.len()).step_by(3).filter(|i| t.is_char_boundary(*i) && t.is_char_boundary(i + 2)) {
            a.analyse(&format!("{}{}", &t[..i], &t[(i + 2).min(t.len())..]));
        }
    }
    for t in ["= = =", "table", "table ->", "essai", "groupe", "groupe a = ", "variable x =", ".", "/", "A.", "A..", "broche", "broche 0 = A", "broche 1..99999999999999999999 = A", "puce", "puce 22", "puce 22 V10", "-> 1", "autres -> 1", "A..B.raz = C", "0x", "table A -> S\n-> 1", "machine", "machine M", "machine M = S", "machine M = S\nétat", "machine M = S\nétat U\n  si\n  si A\n  ->\n  sinon -> \nautres -> U", "état U", "si A -> U", "autres -> U", "machine M = A\nétat U = 9\n-> U"] {
        diags(t);
        diags(&format!("puce 16V8\nbroche 2 = A\nbroche 12 = S\n{t}"));
    }
}

#[test]
fn relecture_d_un_jed() {
    use logigal::relecture::relit;
    let mut a = Atelier::default();
    a.analyse("puce GAL22V10\nbroche 1, 2..4 = CK, A, B, C\nbroche 14 = /S\nbroche 23 = Q\nS = A et non B ou C et Q\nQ := A oux Q\nQ.raz = B et C\nS.valide = C");
    let t = relit(&a.jed().unwrap(), "carte\nmère.jed", true).unwrap();
    for l in ["puce GAL22V10", "# Source : carte mère.jed\n", "broche 1 = H", "broche 2..4 = E2..E4", "broche 14 = /S14", "broche 23 = Q23", "S14 = E2 et non E3\n    ou E4 et Q23", "S14.valide = E4", "Q23.raz = E3 et E4"] {
        assert!(t.contains(l), "« {l} » absent de\n{t}");
    }
    let en = relit(&a.jed().unwrap(), "x.jed", false).unwrap();
    assert!(en.contains("chip GAL22V10") && en.contains("Y14 = I2 and not I3") && en.contains("Q23.reset = I3 and I4"), "{en}");

    let non = |t: &str, m: &str| assert!(relit(t, "", true).unwrap_err().contains(m));
    non("bonjour", "Ce n'est pas un fichier .jed");
    non("\x02x*QF2194*F1*\x03", "Aucun fusible");
    non("\x02x*QF2194*F1*L0000 1*\x03", "vierge, ou protégée");
    non("\x02x*QF1200*F0*L0000 1*\x03", "Ce .jed a 1200 fusibles");
    non("\x02x*QF8*F0*L0000 111111111*\x03", "plus de fusibles");
    // rien de ce qu'on ouvre ne doit faire tomber la relecture
    for n in [0, 1, 2194, 2195, 2706, 5828, 5892, 3210, 3274] {
        for d in ["0", "1"] {
            for l in ["L0 01", "L2192 01", "L99999999999999999999 1", "L"] {
                let _ = relit(&format!("\x02x*QF{n}*F{d}*{l}*\x03"), "", true);
            }
        }
    }
}

#[test]
fn changement_de_nom() {
    let ren = |t: &str, a: &str, b: &str| Atelier::default().renomme(t, a, b);
    let t = "puce 16V8 # E3\nbroche 2..4 = E2..E4\nbroche 12..13 = /S12..S13\nS12 = E2 et non e3\n    ou E4\nS13 = E3\nS12, S13.valide = E2\nessai E3 -> S13";
    assert_eq!(ren(t, "E3", "CS").unwrap(), "puce 16V8 # E3\nbroche 2..4 = E2, CS, E4\nbroche 12..13 = /S12..S13\nS12 = E2 et non CS\n    ou E4\nS13 = CS\nS12, S13.valide = E2\nessai CS -> S13");
    let u = ren(t, "S13", "RAM").unwrap();
    assert!(u.contains("= /S12, /RAM\n") && u.contains("S12, RAM.valide") && u.ends_with("-> RAM"), "{u}");
    let u = ren("puce 16V8\nbroche 2..5 = E2..E5\nbroche 12 = S\nS = E2 et E3 et E4 et E5", "e2", "RD").unwrap();
    assert!(u.contains("= RD, E3..E5\n") && u.contains("S = RD et E3"), "{u}");
    // changer seulement la casse, un groupe ou une variable
    assert!(ren(t, "E2", "e2").unwrap().contains("e2, E3..E4"));
    let v = "puce 16V8\nbroche 2..4 = A15..A13\nbroche 12, 13 = S, T\ngroupe adr = A15..A13\nvariable acc = A15 ou A14\nS = adr dans 0x8000..0x9FFF\nT = acc\nessai adr=0x8000 -> S T";
    let u = ren(&ren(v, "adr", "adresse").unwrap(), "ACC", "accès").unwrap();
    assert!(u.contains("groupe adresse = ") && u.contains("S = adresse dans") && u.contains("T = accès") && u.contains("essai adresse=0x8000"), "{u}");
    // le numéro d'une broche donne sa valeur au groupe
    assert!(ren(v, "A14", "X").unwrap_err().contains("Le groupe « adr »"));
    for (n, m) in [("A15", "déjà pris"), ("t", "déjà pris"), ("et", "mot du langage"), ("broche", "mot du langage"), ("2A", "Un nom commence"), ("A B", "Un nom commence"), ("", "Un nom commence"), ("A-B", "Un nom commence"), (" X", "Un nom commence"), ("X#", "Un nom commence")] {
        assert!(ren(v, "S", n).unwrap_err().contains(m), "{n}");
    }
    assert!(ren("puce 16V8\nbroche 2 = A\nA @", "A", "B").unwrap_err().contains("ligne 3"));
    // Z après « = » et les commandes ne sont pas des noms ; un signal peut porter un mot anglais
    let z = "puce 22V10\nbroche 2, 3 = Z, reset\nbroche 14 = S\nS := Z\nS.valide = Z\nS.reset = reset\nessai -> S=Z";
    let u = ren(&ren(z, "Z", "OUVRE").unwrap(), "reset", "INIT").unwrap();
    assert!(u.contains("S.valide = OUVRE\nS.reset = INIT\nessai -> S=Z"), "{u}");
    assert!(ren(z, "S", "TEST").unwrap().contains("TEST := Z\nTEST.valide = Z"));
    // tous les noms de tous les exemples, aller et retour
    for (_, t) in logigal::EXEMPLES_FR.iter().chain(&logigal::EXEMPLES_EN) {
        let a = analyse(t, &mut Default::default());
        for n in a.signaux.iter().map(|s| &s.nom).chain(&a.variables).chain(a.groupes.iter().map(|g| &g.nom)) {
            match ren(t, n, "nouveau_nom") {
                Ok(u) => assert_eq!(analyse(&u, &mut Default::default()).erreurs, a.erreurs, "{n}\n{u}"),
                Err(e) => assert!(e.contains("tire ses valeurs"), "{n} {e}"),
            }
        }
    }
}

#[test]
fn machines() {
    let tete = "puce 16V8\nbroche 2, 3 = A, B\nbroche 19, 18 = /Q1, /Q0\nbroche 12 = S\n";
    let m = |t: &str, l: usize, x: &str| dit(&format!("{tete}{t}"), l, x);
    let ok = "machine M = Q1, Q0\nétat U\n si A -> V\nétat V\n -> U\n";
    m(ok, 4, "2 valeurs de « M » n'ont pas d'état : elles ramènent à « U »");
    m("machine M = Q1, Q0\nétat U\n si A -> W\nétat VERT\n -> U", 6, "n'est pas un état de « M »");
    m("machine M = Q1, Q0\nétat ROUGE\n si A -> ROUJE", 6, "Voulais-tu écrire « ROUGE »");
    m("machine M = Q1, Q0\nétat U = 4\n -> U", 5, "jusqu'à 3");
    m("machine M = Q1, Q0\nétat U = 1\nétat V = 1", 6, "déjà celle de l'état « U »");
    m("machine M = Q1, Q0\nétat U\n -> V\n si A -> U\nétat V\n -> U", 7, "Ce passage ne sert jamais");
    m("machine M = Q1, Q0\n -> U\nétat U", 5, "doit avoir une condition");
    m("machine M = Q1, Q0\nétat U\n si A -> V\nétat V", 7, "On ne sort jamais de l'état « V »");
    m("machine M = Q1, Q0\nétat U\n si A -> V\nétat V\n -> U\nétat W\n -> U", 9, "Aucun passage ne mène à l'état « W »");
    m("machine M = Q1, Q0", 4, "n'a aucun état");
    m("machine M = A, Q0\nétat U\n si B -> V\nétat V\n -> U", 4, "toujours une entrée");
    m("machine M = Q1, Q0\nétat U\n si A V", 6, "Il manque « -> »");
    m("machine M = Q1, Q0\nétat U\n si -> U", 6, "Ici il faut un signal");
    m("si A -> U", 4, "doit suivre une ligne « machine »");
    m(&format!("{ok}Q0 := A"), 9, "a déjà une équation ligne 5");
    m(&format!("{ok}S = M = X"), 9, "n'est pas un état");
    m(&format!("{ok}S = A = X"), 9, "Ici il faut une valeur");
    m(&format!("{ok}S = U\nessai -> M=X"), 10, "n'est pas un état");
    // sans barre, une 16V8 démarre avec toutes ses mémoires à 1
    dit("puce 16V8\nbroche 2 = A\nbroche 19 = Q\nmachine M = Q\nétat U\n si A -> V\nétat V\n -> U", 6, "démarre dans l'état « V »");
    // une seule faute pour une tête ratée, et des états qui restent connus
    let d = diags(&format!("{tete}machine M = Q1, ZUT\nétat U\n si A -> V\nétat V\n -> U\nS = U"));
    assert_eq!(d.len(), 1, "{d:#?}");
    // un passage en cours de frappe ne fait pas oublier les états qui suivent
    for x in ["s", "si", "si A", "si A ->", "->", "sinon", "autres", "autres ->", "état"] {
        let d = diags(&format!("{tete}machine M = Q1, Q0\nétat U\n si A -> V\n{x}\nétat V\n -> U\nautres -> U\nS = V"));
        assert_eq!(d.iter().filter(|d| d.grave == Gravite::Erreur).count(), 1, "{x} {d:#?}");
    }
    // les mots de la machine restent des noms possibles
    let d = diags("puce 16V8\nbroche 2..4 = SI, STATE, IF\nbroche 5, 6 = MACHINE, ELSE\nbroche 19, 18 = ETAT, SINON\nETAT = SI et STATE ou IF\nSINON = MACHINE et ELSE");
    assert!(d.is_empty(), "{d:#?}");
    // états écrits avant ou après la machine, noms sans accent, remise à zéro par la puce
    let mut a = Atelier::default();
    let t = "puce 22V10\nbroche 2, 3 = A, RESET\nbroche 23, 22 = Q1, Q0\nbroche 14 = S\nS = V\nmachine M = Q1, Q0\netat U = 0\n si A\n   et non RESET -> V\netat V = 2\n sinon -> U\nautres -> U\nM.raz = RESET\nessai A horloge -> V S\nessai RESET -> M=U\nessai V -> M=2\nessai horloge -> U";
    let b = a.analyse(t);
    assert!(b.analyse.diag.is_empty() && b.essais.iter().all(|e| e.bon), "{:#?} {:?}", b.analyse.diag, b.essais.iter().map(|e| (e.l, &e.faux)).collect::<Vec<_>>());
    let u = a.renomme(t, "U", "REPOS").unwrap();
    let u = a.renomme(&u, "A", "SI").unwrap();
    assert!(u.contains("autres -> REPOS") && u.contains("sinon -> REPOS") && u.contains(" si SI\n") && u.contains("-> M=REPOS"), "{u}");
}

/// La table refait l'afficheur d'origine, et chaque ligne dit la même chose que la simulation.
#[test]
fn table_de_verite() {
    let mut a = Atelier::default();
    a.analyse(logigal::EXEMPLES_FR[1].1);
    let t = a.table(None, None);
    assert_eq!((t.entrees.len(), t.sorties.len(), t.total, t.groupee), (4, 7, 16, false));
    assert_eq!(t.lignes[0], ("0000".into(), "1111110".into()));
    assert_eq!(t.lignes[10], ("1010".into(), "1110111".into()));

    // niveaux des broches, barres comprises, avec une sortie qui en relit une autre
    a.analyse("puce 16V8\nbroche 2, 3 = A, /B\nbroche 15 = /S\nbroche 16 = T\nS = A et B\nT = non S");
    let t = a.table(None, Some(false));
    let l: Vec<_> = t.lignes.iter().map(|(e, s)| format!("{e} {s}")).collect();
    assert_eq!(l, ["00 11", "01 11", "10 00", "11 11"]);
    assert_eq!(a.table(Some(t.sorties[1]), None).sorties.len(), 1);
    // B à 1 suffit, sinon A à 0
    let l: Vec<_> = a.table(None, Some(true)).lignes.into_iter().map(|(e, s)| format!("{e} {s}")).collect();
    assert_eq!(l, ["0- 11", "10 00", "11 11"]);

    // sortie coupée, bascule faite de portes, constante
    a.analyse("puce 16V8\nbroche 2, 3 = A, G\nbroche 15 = S\nS = A\nS.valide = G");
    assert_eq!(a.table(None, Some(true)).lignes.iter().map(|x| x.1.as_str()).collect::<String>(), "Z0Z1");
    a.analyse("puce 16V8\nbroche 2, 3 = R, S\nbroche 15 = Q\nQ = S ou (Q et non R)");
    assert_eq!(a.table(None, Some(false)).lignes.iter().map(|x| x.1.as_str()).collect::<String>(), "?101");
    a.analyse("puce 16V8\nbroche 15 = S\nS = 1");
    assert_eq!(a.table(None, None).lignes, [(String::new(), "1".to_string())]);
}

/// Compteur : la table donne l'état suivant, comme un vrai front d'horloge.
#[test]
fn table_a_memoires() {
    use logigal::Geste;
    for (x, une) in [(2, None), (3, None), (4, Some(0)), (4, Some(7))] {
        let mut a = Atelier::default();
        let (n, mem) = { let b = a.analyse(logigal::EXEMPLES_FR[x].1); (b.analyse.signaux.clone(), b.analyse.sorties.iter().filter(|o| o.reg).map(|o| o.s).collect::<Vec<_>>()) };
        let t = a.table(une.map(|k: usize| mem[k]), Some(false));
        assert!(!t.trop && t.total == 1 << t.entrees.len());
        for tour in 0..40usize {
            for (k, i) in t.entrees.iter().enumerate().filter(|(_, i)| !n[**i].sortie) {
                a.geste(Geste::Niveau(*i, ((tour * 7) >> k) & 1 == 1));
            }
            let avant = a.geste(Geste::Niveau(usize::MAX, false));
            let cas = t.entrees.iter().fold(0, |c, i| c * 2 + usize::from(avant.v[*i] != n[*i].bas));
            let apres = a.geste(Geste::Horloge);
            // une sortie directe se lit avant le front, une mémoire après
            let vu: String = t.sorties.iter().map(|i| { let v = if mem.contains(i) { &apres } else { &avant }; if v.z[*i] { 'Z' } else if v.v[*i] != n[*i].bas { '1' } else { '0' } }).collect();
            assert_eq!(t.lignes[cas].1, vu, "exemple {x}, tour {tour}, cas {cas}");
        }
    }
}

#[test]
fn table_trop_longue() {
    let mut a = Atelier::default();
    a.analyse("puce 16V8\nbroche 1..9 = A1..A9\nbroche 11..14 = B1..B4\nbroche 17..19 = B5..B7\nbroche 15, 16 = S, T\nS = A1 et A2 et A3 et A4 et A5 et A6 et A7 et A8\nT = A9 et B1 et B2 et B3 et B4 et B5 et B6 et B7");
    let t = a.table(None, None);
    assert!(t.trop && t.lignes.is_empty() && t.entrees.len() == 16, "{t:?}");
    let s = a.table(Some(t.sorties[0]), None);
    assert!(!s.trop && s.groupee && s.total == 9, "{s:?}");
}
