# Assemble une version prête à copier de GraveoCraft dans ..\dist\GraveoCraft :
#   GraveoCraft.exe, drivers\<modèle>\gc_driver_<modèle>.dll, library\
# Utilisation (depuis le dossier rust) :  .\tools\dist.ps1          (version optimisée)
#                                                  .\tools\dist.ps1 -Debug   (version de développement)
param([switch]$Debug)
$ErrorActionPreference = 'Stop'
$rust = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $rust
Set-Location $rust
if ($Debug) { cargo build; $bin = 'target\debug' } else { cargo build --release; $bin = 'target\release' }
$out = Join-Path $repo 'dist\GraveoCraft'
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force -Path $out | Out-Null
Copy-Item (Join-Path $bin 'graveocraft.exe') (Join-Path $out 'GraveoCraft.exe')
foreach ($d in Get-ChildItem (Join-Path $rust 'drivers') -Directory) {
    $dll = Join-Path $bin ("gc_driver_{0}.dll" -f $d.Name)
    if (Test-Path $dll) {
        $dst = Join-Path $out ("drivers\{0}" -f $d.Name)
        New-Item -ItemType Directory -Force -Path $dst | Out-Null
        Copy-Item $dll $dst
    }
}
Copy-Item (Join-Path $repo 'library') (Join-Path $out 'library') -Recurse
Copy-Item (Join-Path $repo 'LICENSE'), (Join-Path $repo 'LICENCE-polices-OFL.txt') $out
Write-Host "GraveoCraft assemblé dans $out"
Get-ChildItem $out -Recurse -File | ForEach-Object { $_.FullName.Substring($out.Length + 1) }
