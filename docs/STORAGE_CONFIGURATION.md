# Storage Configuration — Awaaz Business

Project root: `D:\Awaaz`. Everything the project creates lives on D: wherever the tool allows it.
Audit date: 2026-12-16.

## 1. Machine audit (measured, not estimated)

| Item | Value |
|---|---|
| C: free | 6.46 GB (78 GB used) |
| D: free | 124.35 GB |
| E: free | 22.42 GB |
| RAM | 15.7 GB |
| GPU | Intel Iris Xe (integrated, 1 GB) — **no CUDA**, all AI runs on CPU |
| Virtualisation | Hypervisor present (WSL 2 platform available, no distros installed) |
| Node.js | v24.21.0 at `E:\SEMESTER 6\INSTALLATIONS\node.exe` (Node 24 is an Active LTS line; the brief asked for 22 LTS — see §5) |
| Python | 3.13.17 at `C:\Users\ahsan\AppData\Local\Programs\Python\Python313` (pre-existing) |
| Git | 2.56.0 at `E:\SEMESTER 6\mad\Git` |
| Java | Temurin JDK 21 (pre-existing, C:) |
| Docker | **Not installed.** Leftover data folder `D:\docker data\DockerDesktopVMM` (84.46 GB) from an earlier install — left untouched. |
| MongoDB / Redis / Kafka | Not installed natively — will run in Docker |
| VS Code | installed (C:, pre-existing) |
| gh CLI, pandoc, LibreOffice, ffmpeg | not installed |

## 2. Where things are stored

| What | Location | How it is forced to D: |
|---|---|---|
| Source code (web, api, ai, infra) | `D:\Awaaz\apps`, `D:\Awaaz\services`, `D:\Awaaz\infra` | project root |
| Node dependencies | `D:\Awaaz\**\node_modules` | installed in-project |
| npm cache | `D:\npm-cache` | pre-existing `npm config get cache` value |
| pip cache | `D:\Awaaz\.cache\pip` | user env var `PIP_CACHE_DIR` |
| Python virtual env | `D:\Awaaz\services\ai\.venv` | created in-project |
| Hugging Face models | `D:\Awaaz\.cache\huggingface` | user env var `HF_HOME` |
| PyTorch hub cache | `D:\Awaaz\.cache\torch` | user env var `TORCH_HOME` |
| Playwright browsers | `D:\Awaaz\.cache\playwright` | user env var `PLAYWRIGHT_BROWSERS_PATH` |
| Temporary audio uploads | `D:\Awaaz\.cache\tmp` (or a Docker volume on D:) | API config `AUDIO_TMP_DIR` |
| Logs | `D:\Awaaz\logs` | logger config |
| Tooling venv (report preview, diagram export) | `D:\Awaaz\.tools\venv` | created in-project |
| Report, screenshots, diagrams, evidence | `D:\Awaaz\docs\report\...` | project root |
| Docker Desktop program | `C:\Users\ahsan\AppData\Local\Programs\DockerDesktop` (**3.22 GB on C:**) | per-user install chosen by the installer; relocating needs a reinstall |
| Docker images, containers, volumes | `D:\docker image\DockerDesktopVMM\DockerDesktop.raw` (sparse disk image) | Docker Desktop setting *Disk image location* (`SailorDataFolder`), engine Docker VMM — verified 2026-12-16 |

## 3. Unavoidable C: usage

| Item | Approx. size | Why |
|---|---|---|
| WSL 2 kernel and Windows feature files | ~0.2–0.5 GB | Windows component; cannot be relocated |
| Docker Desktop settings and small state (`%APPDATA%\Docker`, `%LOCALAPPDATA%\Docker`, `C:\ProgramData\DockerDesktop`) | < 0.3 GB | hard-coded by Docker Desktop |
| Pre-existing Python 3.13, Java 21, VS Code | already installed | reused, not reinstalled |

## 4. Docker installation — result (2026-12-16)

Installed by the user: Docker Desktop, client/server 29.10.1, engine **Docker VMM** (not WSL; `wsl -l` shows no distros). Disk image moved to `D:\docker image`. The program itself landed on C: (3.22 GB), so C: free went 6.46 → 3.23 GB; pulling 1.91 GB of images afterwards did **not** reduce C: (3.8 GB free after). VM memory is the default ~1.9 GB; infra uses ~0.72 GB. The old `D:\docker data` folder (a previous sparse disk image) is untouched.

### Original plan (needs the user — administrator / UAC)

The installer is run by the user because it needs an administrator approval.
Installer: `Docker Desktop Installer.exe` from `https://desktop.docker.com/win/main/amd64/` (official, about 600 MB), downloaded to `D:\Awaaz\.cache\tmp`.

```
Start-Process "D:\Awaaz\.cache\tmp\DockerDesktopInstaller.exe" -Verb RunAs -Wait -ArgumentList 'install','--installation-dir=D:\Programs\Docker','--wsl-default-data-root=D:\docker data'
```

After installation verify in Docker Desktop → Settings → Resources → Advanced → *Disk image location* that it shows a path on D:.
The existing `D:\docker data\DockerDesktopVMM` folder is **not** deleted or modified by the project.

## 5. Decisions and deviations

* **Node 24 instead of Node 22.** Node 24 is already installed and is an LTS line; installing a second Node only to downgrade would cost space for no benefit. Express 5 and all chosen libraries support Node ≥ 20. Containers use the official `node:22-alpine` image so the deployed runtime matches the brief.
* **CPU-only AI.** No CUDA GPU exists, so model sizes are chosen for CPU inference; a mock/text-injection mode keeps the rest of the system testable without models.
