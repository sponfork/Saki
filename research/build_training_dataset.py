import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
PRO_MATCHES = HERE.parent / "data" / "pro_matches.json"

with open(PRO_MATCHES, "r", encoding="utf-8") as f:
    matches = json.load(f)

# pro_matches.json now stores blue/red sides; rebuild the winner/loser view this script uses.
matches = [
    {
        "region": g["region"],
        "winner": g[g["winner"]]["picks"],
        "loser": g["red" if g["winner"] == "blue" else "blue"]["picks"],
        "t1_bans": g["blue"]["bans"],
        "t2_bans": g["red"]["bans"],
    }
    for g in matches["games"]
]

training_data = []

for match in matches:
    # Construct a training conversation sample for Saki
    region = match["region"]
    winner = ", ".join(match["winner"])
    loser = ", ".join(match["loser"])
    bans = ", ".join(match["t1_bans"] + match["t2_bans"])

    conversation = {
        "messages": [
            {
                "role": "system",
                "content": "You are Saki, an elite MLBB draft coach. Analyze professional MPL draft logs and provide tactical composition breakdowns."
            },
            {
                "role": "user",
                "content": f"Analyze an MPL {region} pro match log. Bans included: [{bans}]. Winning team composition: [{winner}]. Losing team composition: [{loser}]. What made the winning draft successful?"
            },
            {
                "role": "assistant",
                "content": f"### Pro Match Analysis\nIn this MPL {region} playoff match, the winning draft secured high-priority flex picks: **{winner}**.\n\n### Key Takeaway\nBy successfully drafting around their win conditions while squeezing out utility picks, they out-scaled the opposing composition (**{loser}**)."
            }
        ]
    }
    training_data.append(conversation)

# Save as JSONL (required for standard SFT pipelines)
with open(HERE / "saki_training_dataset.jsonl", "w", encoding="utf-8") as f:
    for item in training_data:
        f.write(json.dumps(item) + "\n")

print(f"[✔] Converted {len(matches)} match logs into ChatML training pairs!")