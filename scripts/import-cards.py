#!/usr/bin/env python3
"""Prepare a unified card-import manifest from named JSON or CSV and optional scans.

Images must use stable printing IDs (e.g. gg-12.png). Only new card assets
are created; existing scans are never overwritten. The manifest is uploaded
through the administrator-only Compendium importer after assets are deployed.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import re
import zipfile
from pathlib import Path

from card_asset_processing import save_card_variants
from PIL import Image

ID = re.compile(r"^[a-z0-9]+-[1-9]\d*[ab]?(?:-[a-z0-9-]+)?$")
ARRAYS = {"factions", "mechanics", "coreTypes"}
NUMBERS = {"number", "bPower", "damage", "armorRating", "dropAccuracy", "doubleCoreChance"}
OPTIONAL = {"collectorNumber", "fusionPairId", "fusionFace", "armorRating", "dropAccuracy", "doubleCoreChance"}

def records(path: Path) -> list[dict]:
    if path.suffix.lower() == ".json":
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        if isinstance(data, dict):
            data = data["cards"]
        if not isinstance(data, list):
            raise ValueError("JSON must contain a card array.")
        return data
    if path.suffix.lower() != ".csv":
        raise ValueError("Use CSV or named JSON.")
    with path.open(encoding="utf-8-sig", newline="") as file:
        result = []
        for raw in csv.DictReader(file):
            row = {}
            for key, value in raw.items():
                if key is None or value is None:
                    raise ValueError("Malformed CSV row")
                value = value.strip() if key != "effect" else value
                if key in OPTIONAL and not value:
                    continue
                if key in ARRAYS:
                    row[key] = json.loads(value) if value.startswith("[") else [item.strip() for item in value.split(";") if item.strip()]
                elif key in NUMBERS:
                    row[key] = int(value) if value else None
                elif key == "cost":
                    row[key] = "X" if value.upper() == "X" else int(value)
                elif key == "hasProvidedScan":
                    if value.lower() not in {"true","false","1","0",""}:
                        raise ValueError("Invalid hasProvidedScan value")
                    row[key] = value.lower() in {"true","1"}
                elif key == "evolvesFrom":
                    row[key] = value or None
                else:
                    row[key] = value
            result.append(row)
        return result

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--archive", type=Path, action="append", default=[])
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--register-set", nargs=3, metavar=("CODE","NAME","COLLECTOR_TOTAL"))
    parser.add_argument("--allow-duplicate-collectors", action="store_true")
    args = parser.parse_args()
    root = args.repo.resolve()
    if args.output.resolve().is_relative_to((root / "content/cards").resolve()) or args.output.resolve().is_relative_to((root / "public").resolve()):
        parser.error("Write the private import manifest outside canonical and public assets.")
    meta_path = root / "content/sets.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    if args.register_set:
        code, name, total = args.register_set
        code = code.upper()
        if not re.fullmatch(r"[A-Z0-9]+", code) or code in meta["sets"] or int(total) < 1:
            parser.error("Invalid or already registered set.")
        meta["sets"][code] = {"name":name,"collectorTotal":int(total),"recordCount":0,"completeCollectorRange":False,"duplicateCollectorNumbers":"any" if args.allow_duplicate_collectors else []}
        meta["catalogueOrder"].append(code)
        meta["displayOrder"].append(code)
    cards = records(args.input)
    ids = set()
    for card in cards:
        card_id = card.get("id","")
        if not ID.fullmatch(card_id) or card_id in ids or card_id.split("-")[0].upper() not in meta["sets"]:
            raise ValueError("Invalid, duplicate or unregistered card ID: "+card_id)
        ids.add(card_id)
        card.setdefault("art","/assets/cards/card-missing.svg")
        card.setdefault("hasProvidedScan",False)
        card.setdefault("source","Imported card record")
        card.setdefault("slug",card_id)
        card.pop("constructionIdentity",None)
        for key in ("mechanics","coreTypes"):
            card.setdefault(key,[])
    for code in meta["sets"]:
        path = root / "content/cards" / (code.lower()+".json")
        if path.exists():
            collision = ids.intersection(item["id"] for item in json.loads(path.read_text(encoding="utf-8")))
            if collision:
                raise ValueError("Existing live card IDs: "+", ".join(sorted(collision)))
    scans = {}
    for archive in args.archive:
        with zipfile.ZipFile(archive) as bundle:
            for info in bundle.infolist():
                name = Path(info.filename)
                card_id = name.stem.lower()
                if name.suffix.lower() not in {".png",".jpg",".jpeg",".webp"} or card_id not in ids:
                    continue
                if card_id in scans or info.file_size > 32*1024*1024:
                    raise ValueError("Duplicate or oversized scan: "+card_id)
                scans[card_id]=(archive,info.filename)
    for card in cards:
        card_id=card["id"]
        if card_id not in scans:
            continue
        path=root/"public/assets/cards/sets"/card_id.split("-")[0]
        if (path/"full"/(card_id+".webp")).exists() or (path/"thumb"/(card_id+".webp")).exists():
            raise ValueError("Refusing to overwrite an existing scan: "+card_id)
    for card in cards:
        card_id=card["id"]
        if card_id in scans:
            archive,member=scans[card_id]
            code=card_id.split("-")[0]
            path=root/"public/assets/cards/sets"/code
            with zipfile.ZipFile(archive) as bundle, Image.open(io.BytesIO(bundle.read(member))) as image:
                save_card_variants(image,path/"full"/(card_id+".webp"),path/"thumb"/(card_id+".webp"),flip=card["type"] in {"Flip","Flip Hero"})
            card["art"]=f"/assets/cards/sets/{code}/full/{card_id}.webp"
            card["hasProvidedScan"]=True
    if args.register_set:
        meta_path.write_text(json.dumps(meta,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
        (root/"content/cards"/(args.register_set[0].lower()+".json")).write_text("[]\n",encoding="utf-8")
        print("Set registered; run npm run catalogue:compact and deploy metadata before uploading manifest.")
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps({"version":1,"cards":cards},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(f"Prepared {len(cards)} cards and {len(scans)} scans. No cards have been published.")

if __name__=="__main__":
    main()
