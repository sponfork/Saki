import re
import json
import requests

from scraper.paths import PRO_MATCHES

TARGET_URLS = [
    {
        "region": "ID",
        "url": "https://liquipedia.net/mobilelegends/index.php?title=MPL/Indonesia/Season_18/Playoffs&action=raw&section=2"
    },
    {
        "region": "PH",
        "url": "https://liquipedia.net/mobilelegends/index.php?title=MPL/Philippines/Season_18/Playoffs&action=raw&section=2"
    },
    {
        "region": "MY",
        "url": "https://liquipedia.net/mobilelegends/index.php?title=MPL/Malaysia/Season_18/Playoffs&action=raw&section=2"
    }
]

def parse_pro_matches():
    headers = {"User-Agent": "SakiDraftCoach/1.0"}
    all_matches = []

    for target in TARGET_URLS:
        print(f"[*] Parsing {target['region']}...")
        res = requests.get(target["url"], headers=headers)
        if res.status_code != 200:
            continue

        wikitext = res.text
        
        # Split blocks by map/match segments
        blocks = re.findall(r'\|team1side=.*?(?=\n\s*\|team1side|\Z)', wikitext, re.DOTALL)
        
        for block in blocks:
            # Match winner
            winner_match = re.search(r'\|winner=(\d)', block)
            winner = int(winner_match.group(1)) if winner_match else None

            # Match length
            length_match = re.search(r'\|length=([0-9:]+)', block)
            length = length_match.group(1) if length_match else "Unknown"

            # Picks
            t1_picks = re.findall(r'\|t1h\d=([a-zA-Z0-9\-_]+)', block)
            t2_picks = re.findall(r'\|t2h\d=([a-zA-Z0-9\-_]+)', block)

            # Bans
            t1_bans = re.findall(r'\|t1b\d=([a-zA-Z0-9\-_]+)', block)
            t2_bans = re.findall(r'\|t2b\d=([a-zA-Z0-9\-_]+)', block)

            if len(t1_picks) == 5 and len(t2_picks) == 5 and winner:
                winning_team = t1_picks if winner == 1 else t2_picks
                losing_team = t2_picks if winner == 1 else t1_picks

                all_matches.append({
                    "region": target["region"],
                    "length": length,
                    "winner": winning_team,
                    "loser": losing_team,
                    "t1_bans": t1_bans,
                    "t2_bans": t2_bans
                })

    with open(PRO_MATCHES, "w", encoding="utf-8") as f:
        json.dump(all_matches, f, indent=2)

    print(f"[✔] Successfully parsed {len(all_matches)} games with picks and bans!")

if __name__ == "__main__":
    parse_pro_matches()