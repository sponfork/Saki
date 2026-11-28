# research/

Earlier experiments, kept for reference. **The website does not use anything in this folder.**

| File | What it is |
|---|---|
| `finetune_saki_7b.ipynb` | Colab notebook: LoRA fine-tune of Qwen2.5-7B + Gradio demo |
| `rag_assistant.py` | CLI: looks up one hero's counters and asks a Groq model (`GROQ_MODEL` in `.env`) |
| `build_training_dataset.py` | Turns `data/pro_matches.json` into `saki_training_dataset.jsonl` |
| `preview_dataset_format.py` | Checks how the dataset renders with the Qwen chat template |
| `saki_training_dataset.jsonl` | 113 training rows. Note: every assistant reply uses one fixed template, so it teaches a format, not draft reasoning. |

Run the CLI from the repo root: `python research/rag_assistant.py`
