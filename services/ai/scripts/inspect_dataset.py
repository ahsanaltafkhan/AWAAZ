"""Lists files (with sizes) of a Hub dataset under a path prefix. Usage: inspect_dataset.py <repo> <prefix> [...]"""
import sys
from huggingface_hub import HfApi

api = HfApi()
repo = sys.argv[1]
info = api.dataset_info(repo, files_metadata=True)
lic = [t for t in info.tags if t.startswith("license:")]
print(f"== {repo} {lic} sha={info.sha[:10]}")
for prefix in sys.argv[2:]:
    for s in info.siblings:
        if s.rfilename.startswith(prefix):
            print(f"   {s.rfilename:60} {((s.size or 0) / 1e6):8.1f} MB")
