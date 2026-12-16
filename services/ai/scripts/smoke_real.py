"""Loads every real engine and runs one sample through each (catches loading/API problems early)."""
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import numpy as np  # noqa: E402

from app import config  # noqa: E402

t = time.perf_counter()
from app.stt import MmsStt  # noqa: E402
stt = MmsStt()
print(f"MMS loaded in {time.perf_counter() - t:.1f}s", flush=True)
for lang in ["ur", "pa", "ps", "bal", "sd"]:
    t = time.perf_counter()
    out = stt.transcribe(np.random.default_rng(0).normal(0, 0.05, 32000).astype(np.float32), lang)   # noise: just exercises adapter switching
    print(f"  stt {lang}: {time.perf_counter() - t:.2f}s conf={out['confidence']} text={out['text'][:40]!r}", flush=True)

t = time.perf_counter()
from app.translate import Translator  # noqa: E402
tr = Translator()
print(f"translators loaded in {time.perf_counter() - t:.1f}s", flush=True)
for lang, text in [("ur", "احمد نے دو ہزار روپے ادا کیے"), ("bal", "بلال ءَ پانزده سد کلدار دات")]:
    t = time.perf_counter()
    print(f"  mt {lang}: {tr.translate(text, lang)} {time.perf_counter() - t:.2f}s", flush=True)

t = time.perf_counter()
from app.intent import LlmIntent  # noqa: E402
llm = LlmIntent()
print(f"LLM loaded in {time.perf_counter() - t:.1f}s (threads={config.THREADS})", flush=True)
for q in ["Ahmed paid 2000 rupees.", "Ahmed paid 2000 rupees."]:   # second call shows prompt-prefix caching
    t = time.perf_counter()
    print(f"  intent: {llm.extract(q)['intent']} {time.perf_counter() - t:.2f}s", flush=True)
