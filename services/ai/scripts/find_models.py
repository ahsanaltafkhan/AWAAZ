"""Searches the Hugging Face Hub for models mentioning Balochi / Saraiki / Shahmukhi, and checks the
script of MMS vocabularies for the target languages (vocab.json is small)."""
import json
import sys
from huggingface_hub import HfApi, hf_hub_download

api = HfApi()
for term in sys.argv[1:] or ["balochi", "saraiki", "shahmukhi", "baluchi"]:
    print(f"\n== search: {term}")
    for m in api.list_models(search=term, limit=25, full=True):
        tags = [t for t in (m.tags or []) if t.startswith("license:")] + [m.pipeline_tag or "-"]
        print(f"  {m.id:60} downloads={m.downloads} {tags}")

vocab = json.load(open(hf_hub_download("facebook/mms-1b-all", "vocab.json"), encoding="utf-8"))
print("\n== MMS vocab samples")
for code in ["urd-script_arabic", "pan", "pus", "bcc-script_arabic", "snd"]:
    chars = [c for c in vocab.get(code, {}) if len(c) == 1 and c.isalpha()]
    print(f"  {code:20} {''.join(sorted(chars))[:80]}")
