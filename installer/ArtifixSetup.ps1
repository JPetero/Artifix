<#
  Artifix Studio local tools installer (decision 13.58).

  Installs everything the AI OFM studio, clipper, movie creator, music and
  character training need, one part at a time, then tests every tool for real.
  Nothing is left half-installed: every download is resumable and checked by
  size, and the run only ends "READY" when every check passes.

  Usage (double-click ArtifixSetup.cmd, or):
    powershell -ExecutionPolicy Bypass -File ArtifixSetup.ps1 [-Root D:\ArtifixStudio] [-WithH3]
      [-WithLoRAtech] [-CacheDir C:\old\ComfyUI_windows_portable] [-Yes] [-VerifyOnly]

  -WithH3     adds MiniMax H3 (group "h3"); on a GPU with enough VRAM (each
              part's minVramGb, 24 GB for group "h3pro") also its Pro extras.
  -WithLoRAtech adds LoRAtech's node packs and models (group "loratech").
  -CacheDir   folders that already hold model files: matching files (same name
              and size) are linked or copied instead of downloaded.
  -VerifyOnly skips installing and runs only the final checks.
  Windows PowerShell 5.1 compatible.
#>
param(
  [string]$Root = "C:\ArtifixStudio",
  [switch]$WithH3,
  [switch]$WithLoRAtech,
  [string[]]$CacheDir = @(),
  [switch]$Yes,
  [switch]$VerifyOnly,
  # The one website allowed to drive this PC's engine from the browser
  # ("Your PC" engine, decision 13.81). Never "*": any site could use it.
  [string]$SiteOrigin = "https://artifix-studio.vercel.app"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Manifest = Get-Content -Raw -Path (Join-Path $Here "manifest.json") | ConvertFrom-Json
$Comfy = Join-Path $Root "ComfyUI_windows_portable"
$Models = Join-Path $Comfy "ComfyUI"
$Downloads = Join-Path $Root "downloads"
$LogFile = Join-Path $Root "install-log.txt"

function Say([string]$text, [string]$color = "Gray") { Write-Host $text -ForegroundColor $color; Add-Content -Path $LogFile -Value $text -ErrorAction SilentlyContinue }
function Gb([double]$bytes) { "{0:N1} GB" -f ($bytes / 1e9) }

# The GPU decides which parts fit (minVramGb, the "h3pro" group): nvidia-smi
# reports MiB, so a 24 GB card (24564 MiB) rounds to 24.
$gpu = $null
try { $gpu = (& nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1) } catch {}
$vramGb = 0
if ($gpu) { $vramGb = [math]::Round([double](($gpu -split ",")[-1].Trim()) / 1024) }

# Optional parts come with their switch: LoRAtech's with -WithLoRAtech, the
# rest (h3, h3pro) with -WithH3; a part above this card's VRAM is skipped.
$Wanted = @($Manifest.parts | Where-Object {
  if (-not $_.optional) { $true } elseif ($_.group -eq "loratech") { [bool]$WithLoRAtech } else { [bool]$WithH3 }
})
$TooBig = @($Wanted | Where-Object { $_.minVramGb -and $vramGb -lt $_.minVramGb })
$Parts = @($Wanted | Where-Object { -not ($_.minVramGb -and $vramGb -lt $_.minVramGb) })
$Total = ($Parts | Measure-Object -Property bytes -Sum).Sum

New-Item -ItemType Directory -Force -Path $Root, $Downloads | Out-Null

# ---------------------------------------------------------------- intro
if (-not $VerifyOnly) {
  Say ""
  Say "  ARTIFIX STUDIO - LOCAL TOOLS INSTALLER" "Cyan"
  Say "  Everything runs on your own PC: no credits, no tokens." "Cyan"
  Say ""
  foreach ($g in $Manifest.groups.PSObject.Properties) {
    $bytes = ($Parts | Where-Object { $_.group -eq $g.Name } | Measure-Object -Property bytes -Sum).Sum
    if (-not $bytes) { continue }
    Say ("  {0,-10} {1,9}  {2}" -f $g.Name.ToUpper(), (Gb $bytes), $g.Value)
  }
  Say ""
  Say ("  TOTAL DOWNLOAD: {0}   Install folder: {1}" -f (Gb $Total), $Root) "Yellow"
  Say "  DISCLAIMER: this downloads about $(Gb $Total) of software and AI models from their" "Yellow"
  Say "  official free sources (GitHub, Hugging Face, python.org, ollama.com, gyan.dev)." "Yellow"
  Say "  It needs that much free disk space plus 30 GB working space, a stable connection," "Yellow"
  Say "  and can take many hours. An NVIDIA GPU is strongly recommended; without one" "Yellow"
  Say "  everything runs on the processor, far slower but with the same quality." "Yellow"
  Say "  Each model keeps its own license (Apache-2.0, MIT, community licenses)." "Yellow"
  Say "  You may only create content of fictional adults or people who gave consent." "Yellow"
  Say ""
  if (-not $Yes) {
    $answer = Read-Host "  Type I AGREE to start"
    if ($answer -ne "I AGREE") { Say "Cancelled." "Red"; exit 1 }
  }
}

# ---------------------------------------------------------------- system checks
$drive = Get-PSDrive -Name ($Root.Substring(0, 1))
# Files already in place (an earlier run) do not need space again.
$present = 0
foreach ($p in $Parts) {
  if (-not $p.dest) { continue }
  $f = if ($p.dest -like "models/*") { Join-Path $Models ($p.dest -replace "/", "\") } else { Join-Path $Root ($p.dest -replace "/", "\") }
  if (Test-Path $f) { $present += (Get-Item $f).Length }
}
$needed = [double]$Total - $present + 30e9
if (-not $VerifyOnly -and $drive.Free -lt $needed) {
  Say ("Not enough disk space on {0}: {1} free, about {2} needed. Free some space or pass -Root on another drive." -f $drive.Name, (Gb $drive.Free), (Gb $needed)) "Red"
  Say "(Files already downloaded count as done; re-run after freeing space.)" "Red"
  exit 1
}
$ramGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
if ($gpu) { Say "GPU: $gpu MB VRAM.  RAM: $ramGb GB." "Green" } else { Say "No NVIDIA GPU found: tools will run on the processor (slow, same quality). RAM: $ramGb GB." "Yellow" }
foreach ($p in $TooBig) { Say ("Skipped (needs a {0} GB+ GPU, this one has {1} GB): {2}" -f $p.minVramGb, $vramGb, $p.name) "DarkGray" }

# ---------------------------------------------------------------- helpers
function Get-PartPath($p) {
  if ($p.dest -like "models/*") { return (Join-Path $Models ($p.dest -replace "/", "\")) }
  return (Join-Path $Root ($p.dest -replace "/", "\"))
}

function Find-Cached([string]$name, [double]$bytes) {
  foreach ($dir in $CacheDir) {
    if (-not (Test-Path $dir)) { continue }
    $hit = Get-ChildItem -Path $dir -Recurse -File -Filter $name -ErrorAction SilentlyContinue |
      Where-Object { $bytes -le 0 -or $_.Length -eq $bytes } | Select-Object -First 1
    if ($hit) { return $hit.FullName }
  }
  return $null
}

function Get-Url([string]$url, [string]$out, [double]$bytes) {
  # Resumable download: curl -C - continues from the file's own length; our
  # loop retries (never curl --retry, which can append a range twice).
  $part = "$out.part"
  New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
  for ($attempt = 1; $attempt -le 30; $attempt++) {
    & curl.exe -L --fail -s -S -C - --speed-time 60 --speed-limit 20000 -o $part $url
    $code = $LASTEXITCODE
    $len = 0; if (Test-Path $part) { $len = (Get-Item $part).Length }
    if ($code -eq 0 -and ($bytes -le 0 -or $len -eq $bytes)) { Move-Item -Force $part $out; return }
    if ($bytes -gt 0 -and $len -gt $bytes) { Remove-Item -Force $part; Say "  size overshoot, restarting this file" "Yellow" }
    if ($code -eq 33 -or $code -eq 416) { Remove-Item -Force $part -ErrorAction SilentlyContinue }
    Say ("  retry {0}/30 ({1} of {2})" -f $attempt, (Gb $len), (Gb $bytes)) "DarkGray"
    Start-Sleep -Seconds ([math]::Min(60, 5 * $attempt))
  }
  throw "Download failed after 30 attempts: $url"
}

function Install-File($p) {
  $dest = Get-PartPath $p
  if ((Test-Path $dest) -and ($p.bytes -le 0 -or (Get-Item $dest).Length -eq $p.bytes)) { Say "  already installed" "DarkGray"; return }
  $cached = Find-Cached (Split-Path $dest -Leaf) $p.bytes
  New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
  if ($cached) {
    try { New-Item -ItemType HardLink -Path $dest -Target $cached -Force | Out-Null; Say "  linked from $cached" "DarkGray" }
    catch { Copy-Item -Force $cached $dest; Say "  copied from $cached" "DarkGray" }
    return
  }
  Get-Url $p.url $dest $p.bytes
}

function Get-7zr {
  $exe = Join-Path $Downloads "7zr.exe"
  if (-not (Test-Path $exe)) { Get-Url "https://www.7-zip.org/a/7zr.exe" $exe 0 }
  return $exe
}

function Install-Archive($p) {
  $leaf = ($p.url -split "/")[-1]; if ($leaf -notmatch "\.") { $leaf = "$($p.id).zip" }
  $archive = Join-Path $Downloads $leaf
  $target = Join-Path $Root ($p.extractTo -replace "/", "\")
  if ($p.check -and (Test-Path (Join-Path $Root ($p.check -replace "/", "\")))) { Say "  already installed" "DarkGray"; return }
  if ($p.renameTo -and (Test-Path (Join-Path $target $p.renameTo))) { Say "  already installed" "DarkGray"; return }
  $cached = Find-Cached $leaf $p.bytes
  if ($cached) { Copy-Item -Force $cached $archive } elseif (-not (Test-Path $archive) -or ($p.bytes -gt 0 -and (Get-Item $archive).Length -ne $p.bytes)) { Get-Url $p.url $archive $p.bytes }
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  if ($p.kind -eq "7z") { & (Get-7zr) x -y "-o$target" $archive | Out-Null; if ($LASTEXITCODE -ne 0) { throw "Could not unpack $leaf" } }
  else { & tar.exe -xf $archive -C $target; if ($LASTEXITCODE -ne 0) { throw "Could not unpack $leaf" } }
  if ($p.renameTo) {
    $from = $null
    if ($p.renameFrom) { $from = Join-Path $target $p.renameFrom }
    if ($p.renameGlob) { $from = (Get-ChildItem -Path $target -Directory -Filter $p.renameGlob | Select-Object -First 1).FullName }
    if ($from -and (Test-Path $from)) { Rename-Item -Path $from -NewName $p.renameTo }
  }
}

function Install-Exe($p) {
  $check = [Environment]::ExpandEnvironmentVariables(($p.check -replace "\{root\}", $Root))
  if (-not [IO.Path]::IsPathRooted($check)) { $check = Join-Path $Root ($check -replace "/", "\") }
  if (Test-Path $check) { Say "  already installed" "DarkGray"; return }
  $exe = Join-Path $Downloads (($p.url -split "/")[-1])
  $cached = Find-Cached (Split-Path $exe -Leaf) $p.bytes
  if ($cached) { Copy-Item -Force $cached $exe } elseif (-not (Test-Path $exe) -or (Get-Item $exe).Length -ne $p.bytes) { Get-Url $p.url $exe $p.bytes }
  $argList = $p.args -replace "\{root\}", $Root
  $proc = Start-Process -FilePath $exe -ArgumentList $argList -Wait -PassThru
  if (-not (Test-Path $check)) { throw "$($p.name) did not install (exit $($proc.ExitCode))" }
}

function Install-Nupkg($p) {
  # Python's official NuGet package: a complete Python in a zip, no installer
  # and no registry changes (an existing Python on the PC never conflicts).
  $check = Join-Path $Root ($p.check -replace "/", "\")
  if (Test-Path $check) { Say "  already installed" "DarkGray"; return }
  $pkg = Join-Path $Downloads "$($p.id).nupkg.zip"
  if (-not (Test-Path $pkg) -or (Get-Item $pkg).Length -ne $p.bytes) { Get-Url $p.url $pkg $p.bytes }
  $tmp = Join-Path $Downloads "$($p.id)-unpacked"
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  & tar.exe -xf $pkg -C $tmp
  if ($LASTEXITCODE -ne 0) { throw "Could not unpack the Python package" }
  New-Item -ItemType Directory -Force -Path (Split-Path (Split-Path $check)) | Out-Null
  Move-Item -Force (Join-Path $tmp "tools") (Split-Path $check)
  Remove-Item -Recurse -Force $tmp
  if (-not (Test-Path $check)) { throw "Python was not unpacked" }
}

function Python312 { Join-Path $Root "tools\python312\python.exe" }

function Pip([string]$python, [string[]]$pipArgs) {
  & $python -m pip install --disable-pip-version-check --timeout 300 --retries 10 @pipArgs
  if ($LASTEXITCODE -ne 0) { throw "pip install failed: $($pipArgs -join ' ')" }
}

function Get-PackDir($p) { Join-Path (Join-Path $Root ($p.extractTo -replace "/", "\")) $p.renameTo }

# ComfyUI's own torch build (CUDA), numpy and torchvision/torchaudio, as
# constraints: a node pack's requirements.txt may never replace them.
function Get-EngineConstraints {
  $file = Join-Path $Downloads "engine-constraints.txt"
  $py = Join-Path $Comfy "python_embeded\python.exe"
  $pins = @(& $py -m pip list --format=freeze --disable-pip-version-check 2>$null | Where-Object { $_ -match '^(torch|torchvision|torchaudio|numpy)==' })
  Set-Content -Path $file -Value $pins -Encoding ascii
  return $file
}

# A node pack shipped as a zip with "pip": true: its requirements.txt, into
# ComfyUI's embedded Python (a pack without one needs nothing more).
function Install-PackRequirements($p) {
  $req = Join-Path (Get-PackDir $p) "requirements.txt"
  if (-not (Test-Path $req)) { return }
  Say "  installing its Python packages" "DarkGray"
  Pip (Join-Path $Comfy "python_embeded\python.exe") @("-r", $req, "-c", (Get-EngineConstraints))
}

# Fixes to third-party packs, applied after every install (idempotent).
function Apply-PackPatch($p) {
  switch ($p.patch) {
    "director-r2v" {
      # ComfyUI made MiniMaxH3ReferenceToVideo.execute's vae/audio_vae
      # keyword arguments; the Motion Director still passes them in order.
      $file = Join-Path (Get-PackDir $p) "nodes\conditioning.py"
      if (-not (Test-Path $file)) { throw "patch director-r2v: $file not found" }
      $text = [IO.File]::ReadAllText($file)
      $pattern = '(?<head>MiniMaxH3ReferenceToVideo\.execute\()\s*clip,\s*vae,\s*audio_vae,\s*prompt,\s*width,\s*height,\s*length,\s*ref_image_size,(?<ws>\s*)'
      if ($text.Contains("clip=clip, vae=vae, audio_vae=audio_vae")) { Say "  patch director-r2v already applied" "DarkGray"; return }
      if ($text -notmatch $pattern) { throw "patch director-r2v: the Motion Director's MiniMaxH3ReferenceToVideo call changed; update the patch" }
      $text = ([regex]$pattern).Replace($text, {
          param($m)
          $indent = $m.Groups["ws"].Value
          $m.Groups["head"].Value + "  # Artifix patch (13.163): ComfyUI moved vae/audio_vae to keywords" +
            $indent + "clip=clip, vae=vae, audio_vae=audio_vae, prompt=prompt," +
            $indent + "width=width, height=height, length=length, ref_image_size=ref_image_size," + $indent
        }, 1)
      [IO.File]::WriteAllText($file, $text, (New-Object System.Text.UTF8Encoding $false))
      Say "  patched MiniMaxH3ReferenceToVideo call (keyword arguments)" "DarkGray"
    }
    default { throw "Unknown patch $($p.patch)" }
  }
}

# The site's workflow library (decision 13.165): every file it lists, from
# {SiteOrigin}/engine/workflows/, into ComfyUI's workflows\Artifix folder.
# Fetched fresh on every run, so a re-run brings the library's updates.
function Install-Workflows($p) {
  if ($SiteOrigin -notmatch '^https://[A-Za-z0-9.-]+(:[0-9]+)?$') { throw "SiteOrigin must be an https origin, got $SiteOrigin" }
  $target = Join-Path $Root ($p.extractTo -replace "/", "\")
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  foreach ($name in $p.files) {
    $out = Join-Path $target $name
    $tmp = "$out.download"
    Remove-Item -Force $tmp -ErrorAction SilentlyContinue
    $ok = $false
    for ($attempt = 1; $attempt -le 5 -and -not $ok; $attempt++) {
      & curl.exe -L --fail -s -S -o $tmp "$SiteOrigin/engine/workflows/$name"
      $ok = ($LASTEXITCODE -eq 0 -and (Test-Path $tmp) -and (Get-Item $tmp).Length -gt 0)
      if (-not $ok) { Start-Sleep -Seconds (5 * $attempt) }
    }
    if (-not $ok) { throw "Could not download workflow $name from $SiteOrigin" }
    Move-Item -Force $tmp $out
    Say "  $name" "DarkGray"
  }
}

function Install-Venv($p) {
  $venv = Join-Path $Root ($p.venv -replace "/", "\")
  $py = Join-Path $venv "Scripts\python.exe"
  if (-not (Test-Path $py)) { & (Python312) -m venv $venv; if ($LASTEXITCODE -ne 0) { throw "Could not create $venv" } }
  & $py -m pip install --upgrade pip --disable-pip-version-check | Out-Null
  Pip $py @($p.packages)
  if ($p.binaryOnly) { Pip $py (@("--only-binary=:all:") + @($p.binaryOnly)) }
}

function Install-Whisper($p) {
  $py = Join-Path $Root "venvs\clipper\Scripts\python.exe"
  & $py -c "from faster_whisper.utils import download_model; print(download_model('$($p.model)'))"
  if ($LASTEXITCODE -ne 0) { throw "Speech model download failed" }
}

function Ollama-Exe { Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe" }

function Ensure-Ollama {
  try { Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/version" -TimeoutSec 3 | Out-Null; return } catch {}
  Start-Process -FilePath (Ollama-Exe) -ArgumentList "serve" -WindowStyle Hidden
  for ($i = 0; $i -lt 30; $i++) { Start-Sleep 2; try { Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/version" -TimeoutSec 3 | Out-Null; return } catch {} }
  throw "Ollama did not start"
}

function Install-OllamaModel($p) {
  Ensure-Ollama
  for ($attempt = 1; $attempt -le 10; $attempt++) {
    & (Ollama-Exe) pull $p.model
    if ($LASTEXITCODE -eq 0) { return }
    Start-Sleep -Seconds 10
  }
  throw "Could not download $($p.model)"
}

function Install-AitkVenv($p) {
  $dir = Join-Path $Root "ai-toolkit"
  $py = Join-Path $dir "venv\Scripts\python.exe"
  if (-not (Test-Path $py)) { & (Python312) -m venv (Join-Path $dir "venv") }
  & $py -m pip install --upgrade pip --disable-pip-version-check | Out-Null
  Pip $py @("torch==2.13.0", "torchvision==0.28.0", "torchaudio==2.11.0", "--index-url", "https://download.pytorch.org/whl/cu130")
  # The pinned diffusers commit installs from GitHub's archive (a git clone
  # tends to break on slow connections).
  $base = Get-Content (Join-Path $dir "requirements_base.txt")
  $base = $base -replace "^git\+https://github.com/huggingface/diffusers.git@([0-9a-f]+)", 'diffusers @ https://github.com/huggingface/diffusers/archive/$1.zip'
  Set-Content -Path (Join-Path $dir "requirements_base_local.txt") -Value $base -Encoding ascii
  Set-Content -Path (Join-Path $dir "requirements_local.txt") -Value @("-r requirements_base_local.txt", "scipy==1.12.0") -Encoding ascii
  Push-Location $dir; try { Pip $py @("-r", "requirements_local.txt") } finally { Pop-Location }
  # The tested character template (13.68) for the studio's "Train a character
  # LoRA from photos" panel, with this PC's model and dataset paths. An
  # existing (possibly tuned) config is kept.
  $template = Join-Path $dir "config\maya_zimage.yaml"
  if (-not (Test-Path $template)) {
    $model = (Join-Path $Comfy "ComfyUI\models\diffusion_models\z_image_bf16.safetensors") -replace "\\", "/"
    $datasets = (Join-Path $Root "datasets") -replace "\\", "/"
    New-Item -ItemType Directory -Force -Path (Join-Path $Root "datasets") | Out-Null
    $text = (Get-Content (Join-Path $PSScriptRoot "templates\maya_zimage.yaml") -Raw).Replace("{{ZIMAGE_MODEL}}", $model).Replace("{{DATASETS}}", $datasets)
    Set-Content -Path $template -Value $text -Encoding ascii
  }
}

# ---------------------------------------------------------------- install
if (-not $VerifyOnly) {
  $i = 0
  foreach ($p in $Parts) {
    $i++
    Say ("[{0}/{1}] {2}  ({3})" -f $i, $Parts.Count, $p.name, (Gb $p.bytes)) "Cyan"
    try {
      switch ($p.kind) {
        "file" { Install-File $p }
        "voice" { Install-File $p }
        "7z" { Install-Archive $p }
        "zip" { Install-Archive $p }
        "exe" { Install-Exe $p }
        "nupkg" { Install-Nupkg $p }
        "ollama" { Install-OllamaModel $p }
        "venv" { Install-Venv $p }
        "whisper" { Install-Whisper $p }
        "aitk-venv" { Install-AitkVenv $p }
        "workflows" { Install-Workflows $p }
        default { throw "Unknown part kind $($p.kind)" }
      }
      # Also on a re-run over an existing folder, so a repair finishes them.
      if ($p.kind -eq "zip" -and $p.pip -and $p.renameTo) { Install-PackRequirements $p }
      if ($p.patch) { Apply-PackPatch $p }
      if ($p.id -eq "vhs") {
        & (Join-Path $Comfy "python_embeded\python.exe") -m pip install --disable-pip-version-check opencv-python imageio-ffmpeg
      }
      # Smooth motion (decision 13.69): RIFE's packages. torch, numpy, Pillow
      # and torchvision come with ComfyUI; opencv-python comes with VHS above
      # (the pack's opencv-contrib-python would clash with it).
      # Remove background (decision 13.111): BiRefNet runs with onnxruntime,
      # on the GPU through PyTorch's CUDA libraries, else on the CPU.
      if ($p.id -eq "birefnet") {
        Pip (Join-Path $Comfy "python_embeded\python.exe") @("onnxruntime-gpu")
      }
      if ($p.id -eq "frame-interpolation") {
        Pip (Join-Path $Comfy "python_embeded\python.exe") @("einops", "kornia", "scipy", "tqdm")
      }
    } catch {
      Say "  FAILED: $($_.Exception.Message)" "Red"
      Say "  Re-run the installer to continue where it stopped." "Red"
      exit 1
    }
  }
  # Artifix's own ComfyUI node (1080p video upscale, LoRA check, origin
  # guard) ships with this installer: every file of the folder.
  $nodes = Join-Path $Models "custom_nodes\artifix_nodes"
  New-Item -ItemType Directory -Force -Path $nodes | Out-Null
  Copy-Item -Force (Join-Path $Here "artifix_nodes\*.py") $nodes
  # Engine launcher with memory settings for this PC (quality is the same on
  # every PC; more VRAM/RAM only makes it faster, decision 13.50).
  $flags = "--listen 127.0.0.1 --port 8188 --disable-partner-nodes --cache-ram 4"
  if ($SiteOrigin -match '^https://[A-Za-z0-9.-]+(:[0-9]+)?$') { $flags += " --enable-cors-header $SiteOrigin" }
  if ($gpu) { $flags += " --enable-dynamic-vram --async-offload 2 --reserve-vram 0.6" } else { $flags += " --cpu" }
  # 16 GB of RAM or less: no pinned memory, so Windows keeps room (13.85).
  if ($gpu -and $ramGb -le 16) { $flags += " --disable-pinned-memory" }
  Set-Content -Path (Join-Path $Root "Start-Artifix-Engine.cmd") -Encoding ascii -Value @(
    "@echo off",
    "cd /d `"$Comfy`"",
    ".\python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build $flags"
  )
}

# ---------------------------------------------------------------- verify
Say ""
Say "CHECKING EVERY TOOL..." "Cyan"
$results = New-Object System.Collections.ArrayList
function Check([string]$name, [scriptblock]$test) {
  $ok = $false; $detail = ""
  try { $detail = & $test; $ok = $true } catch { $detail = $_.Exception.Message }
  [void]$results.Add([pscustomobject]@{ Ok = $ok; Name = $name; Detail = "$detail" })
  if ($ok) { Say ("  [ OK ] {0}  {1}" -f $name, $detail) "Green" } else { Say ("  [FAIL] {0}  {1}" -f $name, $detail) "Red" }
}

foreach ($p in $Parts | Where-Object { $_.kind -in @("file", "voice") }) {
  Check $p.name { $f = Get-PartPath $p; if (-not (Test-Path $f)) { throw "missing $f" }; $len = (Get-Item $f).Length; if ($p.bytes -gt 0 -and $len -ne $p.bytes) { throw "size $len, expected $($p.bytes)" }; Gb $len }
}
foreach ($p in $Parts | Where-Object { $_.kind -eq "workflows" }) {
  Check $p.name { $dir = Join-Path $Root ($p.extractTo -replace "/", "\"); $gone = @($p.files | Where-Object { -not (Test-Path (Join-Path $dir $_)) }); if ($gone.Count) { throw "missing $($gone -join ', ')" }; "$($p.files.Count) files" }
}
Check "FFmpeg" { $ff = Join-Path $Root "tools\ffmpeg\bin\ffmpeg.exe"; (& $ff -hide_banner -version | Select-Object -First 1) }
Check "Clipper speech-to-text on GPU" {
  $py = Join-Path $Root "venvs\clipper\Scripts\python.exe"
  $out = & $py -c "import faster_whisper, ctranslate2; print('faster-whisper', faster_whisper.__version__, 'cuda devices', ctranslate2.get_cuda_device_count())"
  if ($LASTEXITCODE -ne 0) { throw "import failed" }; $out
}
Check "Narration voices (Piper)" { $py = Join-Path $Root "venvs\clipper\Scripts\python.exe"; & $py -c "import piper; print('piper ok')"; if ($LASTEXITCODE -ne 0) { throw "import failed" } }
Check "AI assistant (Ollama + qwen3-vl:8b)" {
  Ensure-Ollama
  $tags = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 10
  if (-not ($tags.models | Where-Object { $_.name -eq "qwen3-vl:8b" })) { throw "model not pulled" }; "ready"
}
Check "Character training (AI Toolkit)" {
  $py = Join-Path $Root "ai-toolkit\venv\Scripts\python.exe"
  $out = & $py -c "import torch, diffusers; print('torch', torch.__version__, 'cuda', torch.cuda.is_available())"
  if ($LASTEXITCODE -ne 0) { throw "import failed" }; $out
}
Check "Image/video engine (ComfyUI, nodes, models)" {
  $proc = Start-Process -FilePath (Join-Path $Comfy "python_embeded\python.exe") -WorkingDirectory $Comfy -ArgumentList "-s ComfyUI\main.py --windows-standalone-build --listen 127.0.0.1 --port 8189 --disable-partner-nodes" -WindowStyle Hidden -PassThru
  try {
    $info = $null
    for ($t = 0; $t -lt 120 -and -not $info; $t++) { Start-Sleep 3; try { $info = Invoke-RestMethod -Uri "http://127.0.0.1:8189/object_info" -TimeoutSec 20 } catch {} }
    if (-not $info) { throw "ComfyUI did not start (see $Comfy)" }
    $need = @("VHS_VideoCombine", "ArtifixUpscaleFrames", "UNETLoader", "WanImageToVideo", "KSamplerAdvanced", "TextEncodeQwenImageEditPlus", "TextEncodeAceStepAudio1.5", "RIFE VFI")
    if ($WithH3) { $need += "MiniMaxH3ImageToVideo" }
    $missing = @($need | Where-Object { -not $info.PSObject.Properties[$_] })
    if ($missing.Count) { throw "missing nodes: $($missing -join ', ')" }
    $listed = (($info.UNETLoader.input.required.unet_name[0]) + ($info.CLIPLoader.input.required.clip_name[0]) + ($info.VAELoader.input.required.vae_name[0]))
    $notSeen = @($Parts | Where-Object { $_.dest -like "models/diffusion_models/*" -or $_.dest -like "models/text_encoders/*" -or $_.dest -like "models/vae/*" } | ForEach-Object { Split-Path $_.dest -Leaf } | Where-Object { $listed -notcontains $_ })
    if ($notSeen.Count) { throw "models ComfyUI cannot see: $($notSeen -join ', ')" }
    "all nodes and models loaded"
  } finally { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
}

$failed = @($results | Where-Object { -not $_.Ok })
$report = Join-Path $Root "install-report.txt"
$results | ForEach-Object { "{0}  {1}  {2}" -f ($(if ($_.Ok) { "OK  " } else { "FAIL" })), $_.Name, $_.Detail } | Set-Content -Path $report -Encoding utf8
Say ""
if ($failed.Count -eq 0) {
  Say "READY: every tool passed its check. Start the engine with $Root\Start-Artifix-Engine.cmd" "Green"
  exit 0
}
Say "NOT READY: $($failed.Count) check(s) failed (see $report). Re-run the installer to repair." "Red"
exit 2
