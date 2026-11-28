from datasets import load_dataset
from unsloth import FastLanguageModel
import torch

# 1. Load Model and Tokenizer (same config used for training)
model, tokenizer = FastLanguageModel.from_pretrained(
    model_name="unsloth/Qwen2.5-7B-Instruct-bnb-4bit",
    max_seq_length=2048,
    load_in_4bit=True,
)

# 2. Set up the correct Chat Template (maps system/user/assistant roles to model tokens)
from unsloth.chat_templates import get_chat_template

tokenizer = get_chat_template(
    tokenizer,
    chat_template="qwen", # Matches your Qwen base model
)

# 3. Load your JSONL dataset
dataset = load_dataset("json", data_files="saki_training_dataset.jsonl", split="train")

# 4. Formatting function to map conversations into prompt text tensors
def formatting_prompts_func(batch):
    texts = []
    for messages in batch["messages"]:
        # Applies the tokenizer's chat template formatting string
        text = tokenizer.apply_chat_template(
            messages, 
            tokenize=False, 
            add_generation_prompt=False
        )
        texts.append(text)
    return {"text": texts}

# Apply formatting across the dataset
formatted_dataset = dataset.map(formatting_prompts_func, batched=True)

print(f"[✔] Successfully formatted {len(formatted_dataset)} training samples.")
print(f"[+] Sample tokenized string preview:\n{formatted_dataset[0]['text'][:300]}...")