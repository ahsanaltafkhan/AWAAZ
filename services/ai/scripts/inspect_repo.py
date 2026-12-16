"""Prints a repo's files (with sizes), licence tag and config architecture. Usage: inspect_repo.py <repo> [...]"""
import json
import sys
from huggingface_hub import HfApi, hf_hub_download

api = HfApi()
for repo in sys.argv[1:]:
    info = api.model_info(repo, files_metadata=True)
    lic = [t for t in info.tags if t.startswith("license:")]
    print(f"\n== {repo}  {lic}  pipeline={info.pipeline_tag}  updated={info.last_modified:%Y-%m-%d}")
    for s in info.siblings:
        print(f"   {s.rfilename:55} {((s.size or 0) / 1e6):8.1f} MB")
    names = [s.rfilename for s in info.siblings]
    for f in ("config.json", "adapter_config.json"):
        if f in names:
            cfg = json.load(open(hf_hub_download(repo, f), encoding="utf-8"))
            print(f"   {f}: arch={cfg.get('architectures')} model_type={cfg.get('model_type')} base={cfg.get('base_model_name_or_path') or cfg.get('_name_or_path')}")
    if "README.md" in names:
        txt = open(hf_hub_download(repo, "README.md"), encoding="utf-8").read()
        print("   README:", " ".join(txt.split())[:700])
