//! Boîtes « Ouvrir » et « Enregistrer sous » de Windows.
//!
//! Windows garde la main une bonne demi-seconde après la disparition de la boîte. On rend donc la réponse
//! dès qu'elle disparaît ; le fil qui l'a ouverte finit son ménage de son côté.

use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, AtomicIsize, Ordering::SeqCst},
    Arc, Mutex,
};
use std::time::Duration;
use windows::core::{implement, Interface, Ref, Result, HSTRING, PCWSTR};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE};
use windows::Win32::System::Ole::IOleWindow;
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{
    FileOpenDialog, FileSaveDialog, IFileDialog, IFileDialogEvents, IFileDialogEvents_Impl, IShellItem, SHCreateItemFromParsingName, FDEOR_DEFAULT, FDESVR_DEFAULT, FDE_OVERWRITE_RESPONSE,
    FDE_SHAREVIOLATION_RESPONSE, SIGDN_FILESYSPATH,
};
use windows::Win32::UI::WindowsAndMessaging::IsWindowVisible;

/// Ce que la boîte affiche ; `name` : nom proposé, seulement pour un enregistrement.
pub struct Choice {
    pub title: Option<String>,
    pub dir: Option<PathBuf>,
    pub name: Option<String>,
    pub filters: Vec<(String, Vec<String>)>,
}

/// Suivi de la boîte, partagé avec le fil qui guette sa disparition.
#[derive(Default)]
struct Watch {
    hwnd: AtomicIsize,
    accepted: AtomicBool,
    path: Mutex<Option<PathBuf>>,
    over: AtomicBool,
}

#[implement(IFileDialogEvents)]
struct Events(Arc<Watch>);

impl IFileDialogEvents_Impl for Events_Impl {
    fn OnFileOk(&self, dlg: Ref<IFileDialog>) -> Result<()> {
        *self.0.path.lock().unwrap() = dlg.ok().and_then(result).ok();
        self.0.accepted.store(true, SeqCst);
        Ok(())
    }
    fn OnFolderChanging(&self, _: Ref<IFileDialog>, _: Ref<IShellItem>) -> Result<()> {
        Ok(())
    }
    /// Appelé aussi à l'ouverture : c'est là que la fenêtre est connue.
    fn OnFolderChange(&self, dlg: Ref<IFileDialog>) -> Result<()> {
        if let Ok(h) = dlg.ok().and_then(|d| d.cast::<IOleWindow>()).and_then(|w| unsafe { w.GetWindow() }) {
            self.0.hwnd.store(h.0 as isize, SeqCst);
        }
        Ok(())
    }
    fn OnSelectionChange(&self, _: Ref<IFileDialog>) -> Result<()> {
        Ok(())
    }
    fn OnShareViolation(&self, _: Ref<IFileDialog>, _: Ref<IShellItem>) -> Result<FDE_SHAREVIOLATION_RESPONSE> {
        Ok(FDESVR_DEFAULT)
    }
    fn OnTypeChange(&self, _: Ref<IFileDialog>) -> Result<()> {
        Ok(())
    }
    fn OnOverwrite(&self, _: Ref<IFileDialog>, _: Ref<IShellItem>) -> Result<FDE_OVERWRITE_RESPONSE> {
        Ok(FDEOR_DEFAULT)
    }
}

fn result(dlg: &IFileDialog) -> Result<PathBuf> {
    unsafe {
        let p = dlg.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let path = p.to_string().map(PathBuf::from);
        CoTaskMemFree(Some(p.0 as _));
        Ok(path?)
    }
}

/// Fichier à ouvrir, ou `None` si le choix est annulé.
pub async fn open(c: Choice) -> Option<PathBuf> {
    ask(c, false).await
}

/// Emplacement où enregistrer, ou `None` si le choix est annulé.
pub async fn save(c: Choice) -> Option<PathBuf> {
    ask(c, true).await
}

async fn ask(c: Choice, save: bool) -> Option<PathBuf> {
    let (tx, mut rx) = tauri::async_runtime::channel(2);
    let (watch, first) = (Arc::new(Watch::default()), tx.clone());
    let w = watch.clone();
    std::thread::spawn(move || {
        if let Some(answer) = vanished(&w, save) {
            let _ = first.blocking_send(answer);
        }
    });
    std::thread::spawn(move || {
        let com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) }.is_ok();
        let r = show(&c, save, &watch).ok();
        watch.over.store(true, SeqCst);
        let _ = tx.blocking_send(r);
        if com {
            unsafe { CoUninitialize() };
        }
    });
    rx.recv().await.flatten()
}

/// Attend que la boîte disparaisse. Rend la réponse si elle est sûre : fichier à ouvrir, ou choix annulé.
/// Pour un enregistrement accepté, `None` : seul Windows connaît le nom définitif (extension, remplacement refusé).
fn vanished(w: &Watch, save: bool) -> Option<Option<PathBuf>> {
    let mut shown = false;
    while !w.over.load(SeqCst) {
        let visible = unsafe { IsWindowVisible(HWND(w.hwnd.load(SeqCst) as _)) }.as_bool();
        if shown && !visible {
            if !w.accepted.load(SeqCst) {
                return Some(None);
            }
            let path = w.path.lock().unwrap().take();
            return if save { None } else { path.map(Some) };
        }
        shown = visible;
        std::thread::sleep(Duration::from_millis(15));
    }
    None
}

fn show(c: &Choice, save: bool, watch: &Arc<Watch>) -> Result<PathBuf> {
    unsafe {
        let dlg: IFileDialog = CoCreateInstance(if save { &FileSaveDialog } else { &FileOpenDialog }, None, CLSCTX_INPROC_SERVER)?;
        if let Some(e) = c.filters.first().and_then(|f| f.1.first()) {
            dlg.SetDefaultExtension(&HSTRING::from(e))?;
        }
        let texts: Vec<(HSTRING, HSTRING)> = c.filters.iter().map(|(l, e)| (l.into(), patterns(e).into())).collect();
        let specs: Vec<_> = texts.iter().map(|(l, p)| COMDLG_FILTERSPEC { pszName: PCWSTR(l.as_ptr()), pszSpec: PCWSTR(p.as_ptr()) }).collect();
        dlg.SetFileTypes(&specs)?;
        if let Some(d) = c.dir.as_deref().and_then(folder) {
            dlg.SetFolder(&d)?;
        }
        if let Some(n) = &c.name {
            dlg.SetFileName(&HSTRING::from(n))?;
        }
        if let Some(t) = &c.title {
            dlg.SetTitle(&HSTRING::from(t))?;
        }
        let events: IFileDialogEvents = Events(watch.clone()).into();
        let cookie = dlg.Advise(&events)?;
        let r = dlg.Show(None).and_then(|()| result(&dlg));
        let _ = dlg.Unadvise(cookie);
        r
    }
}

fn folder(d: &Path) -> Option<IShellItem> {
    unsafe { SHCreateItemFromParsingName(&HSTRING::from(d), None) }.ok()
}

/// « *.bin;*.hex »
fn patterns(ext: &[String]) -> String {
    ext.iter().map(|e| format!("*.{e}")).collect::<Vec<_>>().join(";")
}

#[cfg(test)]
mod tests {
    #[test]
    fn motifs_de_fichiers() {
        assert_eq!(super::patterns(&["bin".into(), "hex".into()]), "*.bin;*.hex");
        assert_eq!(super::patterns(&["*".into()]), "*.*");
    }
}
