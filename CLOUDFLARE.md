# Putting 1% better online (Cloudflare)

The app runs as a Cloudflare Worker that serves the page and a small sync API. Each person's data is
kept in a Cloudflare D1 database. Each person has their own account and their own data. Every
device keeps a copy, works offline, and merges its changes when it reconnects.

You only need Python, which is already installed. Node and npm are not needed.

## 1. Create an API token (once)

1. Sign in at https://dash.cloudflare.com. Creating an account is free.
2. Go to **My Profile → API Tokens → Create Token**. At the bottom, choose
   **Create Custom Token → Get started**.
3. Name it `1% better deploy`. Add these permissions:
   - **Account · Workers Scripts · Edit**
   - **Account · D1 · Edit**
4. Under **Account Resources**, choose **Include → your account**.
5. Click **Continue to summary**, then **Create Token**. Copy the token.

## 2. Deploy

```
cd ~/AKIM/REPOSITORY_GIT/akim_tracker
./deploy.py
```

The first time, it asks for the token. It hides what you type and saves the token in
`~/.config/one-percent-better/cloudflare-token`, where only you can read it. Then it does three
things:
1. Creates the database.
2. Uploads the app.
3. Prints the address, like `https://one-percent-better.<you>.workers.dev`.

If your account has no workers.dev subdomain yet, it tells you so. Run it again with a name you like:

```
WORKERS_SUBDOMAIN=akim ./deploy.py
```

Run `./deploy.py` again whenever the app changes.

## 3. Create the two accounts

```
./add-user.py      # run once per person: choose a name and a password
./add-user.py --list
```

Passwords are typed into your terminal. They are only stored as a salted hash, never in plain text.
Running it again for an existing name sets a new password and signs that person out everywhere.
Once signed in, each person can also change their own password in the app under **Settings → Change
password**. It asks for the current password first.

## 4. Use it

On each device:
1. Open the address.
2. Click the avatar, then **Sign in**.
3. On a phone, use **Add to Home Screen** to install it.

To bring over what you entered locally before:
1. On the old page, go to **Settings → Export data**.
2. On the online app, go to **Settings → Import data**.
3. Then sign in.

## Privacy

- **The page is public, but it's empty.** Anyone with the address can load an empty tracker.
  Nothing is readable without signing in.
- **Each account sees only its own data.** The server checks this on every request.
- **Guessing passwords is blocked.** After 8 wrong attempts, the account is locked for 15 minutes.
- **Signing out removes that device's copy.** It does not delete anything from the account.
