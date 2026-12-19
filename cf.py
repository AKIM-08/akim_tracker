"""Tiny Cloudflare API helper shared by deploy.py and add-user.py (standard library only).

The API token is read from $CLOUDFLARE_API_TOKEN or ~/.config/one-percent-better/cloudflare-token.
If neither exists, you're asked for it once (hidden input) and it's saved there, readable only by you.
"""
import getpass
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request

API = "https://api.cloudflare.com/client/v4"
NAME = "one-percent-better"  # Worker and D1 database name
TOKEN_FILE = pathlib.Path.home() / ".config" / "one-percent-better" / "cloudflare-token"


def die(msg):
    sys.exit(f"Error: {msg}")


def token():
    t = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    if t:
        return t
    if TOKEN_FILE.exists():
        return TOKEN_FILE.read_text().strip()
    if not sys.stdin.isatty():
        die(f"no API token. Run this in a terminal once to enter it, or put it in {TOKEN_FILE}")
    t = getpass.getpass("Cloudflare API token (input hidden): ").strip()
    if not t:
        die("no token entered")
    TOKEN_FILE.parent.mkdir(parents=True, exist_ok=True)
    TOKEN_FILE.touch(mode=0o600)
    TOKEN_FILE.chmod(0o600)
    TOKEN_FILE.write_text(t + "\n")
    print(f"Saved the token to {TOKEN_FILE} (only you can read it).")
    return t


def call(method, path, body=None, raw=None, content_type="application/json"):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(API + path, data=data, method=method, headers={
        "Authorization": "Bearer " + token(),
        **({"Content-Type": content_type} if data is not None else {}),
    })
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            res = json.load(r)
    except urllib.error.HTTPError as e:
        try:
            res = json.load(e)
        except Exception:
            die(f"{method} {path}: HTTP {e.code}")
    if not res.get("success"):
        errs = "; ".join(f"{x.get('code')}: {x.get('message')}" for x in res.get("errors", [])) or "unknown error"
        raise RuntimeError(f"{method} {path}: {errs}")
    return res.get("result")


def account_id():
    if os.environ.get("CLOUDFLARE_ACCOUNT_ID"):
        return os.environ["CLOUDFLARE_ACCOUNT_ID"]
    accounts = call("GET", "/accounts")
    if not accounts:
        die("the token can't see any account. Give it Account permissions (see CLOUDFLARE.md)")
    if len(accounts) > 1:
        names = ", ".join(f"{a['name']} ({a['id']})" for a in accounts)
        die(f"the token sees several accounts: {names}. Set CLOUDFLARE_ACCOUNT_ID to one of them")
    return accounts[0]["id"]


def database_id(acc, create=False):
    found = [d for d in call("GET", f"/accounts/{acc}/d1/database?name={NAME}") or [] if d["name"] == NAME]
    if found:
        return found[0]["uuid"]
    if not create:
        die("the database doesn't exist yet. Run ./deploy.py first")
    print(f"Creating D1 database {NAME}…")
    return call("POST", f"/accounts/{acc}/d1/database", {"name": NAME})["uuid"]


def query(acc, db, sql, params=None):
    body = {"sql": sql}
    if params is not None:
        body["params"] = params
    return call("POST", f"/accounts/{acc}/d1/database/{db}/query", body)
