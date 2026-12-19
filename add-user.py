#!/usr/bin/env python3
"""Create a 1% better account, or set a new password for an existing one.

  ./add-user.py            asks for a name and a password (hidden)
  ./add-user.py --list     shows the existing names

Setting a new password signs that person out on all their devices.
"""
import getpass
import hashlib
import re
import secrets
import sys

import cf

ITERATIONS = 100000  # must match worker/api.js


def main():
    acc = cf.account_id()
    db = cf.database_id(acc)
    if "--list" in sys.argv:
        rows = cf.query(acc, db, "SELECT name FROM users ORDER BY name")[0]["results"]
        print("\n".join(r["name"] for r in rows) or "(no accounts yet)")
        return

    name = input("Name (letters, numbers, . _ -): ").strip().lower()
    if not re.fullmatch(r"[a-z0-9._-]{1,32}", name):
        cf.die("use 1–32 letters, numbers, dots, underscores or dashes")
    password = getpass.getpass("Password (at least 8 characters, hidden): ")
    if len(password) < 8:
        cf.die("the password is too short")
    if getpass.getpass("Same password again: ") != password:
        cf.die("the passwords don't match")

    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, ITERATIONS, 32)
    cf.query(acc, db, "INSERT INTO users (name, salt, hash) VALUES (?1, ?2, ?3) "
             "ON CONFLICT(name) DO UPDATE SET salt = excluded.salt, hash = excluded.hash, fails = 0, locked_until = 0",
             [name, salt.hex(), digest.hex()])
    cf.query(acc, db, "DELETE FROM sessions WHERE name = ?1", [name])
    print(f"Done: “{name}” can now sign in.")


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as e:
        cf.die(str(e))
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nCancelled.")
