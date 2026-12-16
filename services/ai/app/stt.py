"""Stage 1: speech-to-text with Meta MMS-1b-all (one model, one small adapter per language)."""
import threading

import numpy as np

from . import config
from .translit import gurmukhi_to_shahmukhi


class MmsStt:
    def __init__(self):
        import torch
        from transformers import AutoProcessor, Wav2Vec2ForCTC

        torch.set_num_threads(config.THREADS)
        path = config.model_path(config.STT_REPO)
        if not path:
            raise RuntimeError("MMS model not downloaded (run scripts/download_models.py)")
        self.torch = torch
        self.processor = AutoProcessor.from_pretrained(path, target_lang="urd-script_arabic", local_files_only=True)
        self.model = Wav2Vec2ForCTC.from_pretrained(path, target_lang="urd-script_arabic", ignore_mismatched_sizes=True, local_files_only=True)
        self.model.eval()
        self.current = "urd-script_arabic"
        self.lock = threading.Lock()   # adapter switching mutates the model

    def transcribe(self, samples: np.ndarray, lang: str) -> dict:
        adapter = config.LANGUAGES[lang]["mms"]
        with self.lock:
            if adapter != self.current:
                self.processor.tokenizer.set_target_lang(adapter)
                self.model.load_adapter(adapter, local_files_only=True)
                self.current = adapter
            inputs = self.processor(samples, sampling_rate=16_000, return_tensors="pt")
            with self.torch.inference_mode():
                logits = self.model(**inputs).logits[0]
            ids = logits.argmax(dim=-1)
            text = self.processor.decode(ids).strip()
        # Confidence: mean top probability over frames that are not CTC blank.
        probs = logits.softmax(dim=-1).max(dim=-1).values
        blank = self.processor.tokenizer.pad_token_id
        speech = probs[ids != blank]
        confidence = float(speech.mean()) if speech.numel() else 0.0
        display = gurmukhi_to_shahmukhi(text) if lang == "pa" else text
        return {"text": text, "display": display, "confidence": round(confidence, 3), "model": config.model_tag(config.STT_REPO)}
