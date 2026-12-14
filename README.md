# COS Local

A dashboard for your C1S accounts that runs on your own
computer. It shows the best offer per store across your accounts, which gift
cards are in stock, upcoming payouts and gift card balances. Your account data
stays on your computer.

You need Windows 10 or 11, or a Mac with macOS 13.5 or newer, and Chrome, Edge
or Brave.

## Install on Windows

1. Download **COS-Local-(version)-win-x64.zip** from the
   [newest release](https://github.com/hdan00/cos-local-download/releases/latest). If the browser
   says it is not commonly downloaded, open the menu next to the download and
   choose Keep.
2. Right-click the zip file, choose **Properties**, tick **Unblock** and click OK.
   With this step Windows does not warn you later.
3. Right-click the zip file again and choose **Extract All**.
4. In the new folder, double-click **Start COS Local.bat**. If Windows shows
   "Windows protected your PC", click **More info**, then **Run anyway**.

COS Local installs itself and opens its setup page in its own window, using the
Chrome, Edge or Brave you already have. You can then delete the zip and the folder.
To open COS Local later, use **COS Local Dashboard** in the Start Menu. The gear in
the dashboard opens the setup page.

## Install on a Mac

1. Open the **Terminal** app (press Cmd+Space, type Terminal, press Return).
2. Paste this line and press Return:

   ```
   curl -fsSL https://github.com/hdan00/cos-local-download/releases/latest/download/install-mac.sh | bash
   ```

It does not ask for a password. COS Local installs itself and opens its setup
page in its own window, using the Chrome, Edge or Brave you already have. macOS may
say "Background Items Added". That is COS Local starting when you sign in, and you can
switch it off on the setup page under **Backups and settings**. To open COS Local
later, use the **COS Local** app in your Applications folder. The gear in the
dashboard opens the setup page.

## Set up your browser profiles

The setup page lists your Chrome, Edge and Brave profiles. Press **Set up** next to a
profile that you use for C1S. The steps open in that profile's own window, one at a
time, with a picture of each click:

1. Add Tampermonkey, the free extension that runs the COS scripts.
2. Switch on "Allow User Scripts" for it.
3. Install two scripts: **COS Apps** and the **collector**. The page sees by itself
   when they run.
4. Choose if COS Local scans by itself every few hours, or only when you press Scan.
   If it scans by itself, one more step keeps the shopping tab awake.
5. Run the first scan. It takes about 5 to 10 minutes, and you see your own numbers
   come in.

Then do the same for your next profile. Press **Hide** next to a profile that you don't
use for C1S. It leaves the list, and you can show it again at any time.

The optional page **Email offers** adds the
offers that C1S sends to your Gmail.

## Two ways to have the apps

There are four apps: Offer Sorter, Rewards Tracker, Redemption List and Gift Card
Wallet.

- **COS Apps** is one script with all four. The setup page suggests it.
- **The separate apps** are one script each. Use them if you already have them, or if
  you want only some of them. In step 3, press "I use the separate apps".

Both update by themselves. Both use the same saved data in your browser, so you can
change from one to the other at any time and lose nothing. If a profile has both, COS
Apps runs and the separate apps wait.

## Update

The setup page tells you when a newer version is out. Do the install steps
again. Your accounts and settings stay.

## Your data is safe

The four apps keep your trips, favourites, alerts and gift card balances inside the
browser. A browser can lose them, for example when somebody clears its data. So COS Local
keeps copies of them outside the browser: one a day for 30 days, then one a month for a
year. An emptier copy never takes the place of a fuller one.

To bring a copy back, open the setup page in that profile. Open **Backups and settings**,
then **Saved copies**, and press **Restore**. What the profile has now is saved first, so
you can undo it.

The copies are on your computer. If you also want them in a second place, switch on
**Also keep copies in OneDrive** there.

## New in 0.3.1

- You can hide browser profiles that you don't use for C1S. The button under the list
  shows them again.
- The collector's panel on the shopping page no longer asks for a "Store URL" and a
  "Token". There was never anything to fill in. Now one line says that it sends to COS
  Local on this computer.
- The title of that panel says which collector it is: (local) belongs to COS Local.
- After you change from the four separate apps to COS Apps, step 3 shows how to switch the
  old ones off in Tampermonkey.

## New in 0.3.0

- COS Local now keeps many dated copies of what the apps saved, and you can bring any of
  them back. It tells you when a profile suddenly has much less than before.
- If you want, it also keeps a daily copy in your OneDrive folder. This is off at first.
- The setup page is new. It takes you through one profile at a time, one step at a
  time, and shows every click in a picture. After the first scan it shows your own
  numbers.
- A new profile needs two scripts. Before, it needed five.
- A scan now also works while its tab is in the background.
- If you have the four separate apps, one script can take their place. Press **Set up**
  or **Update** for a profile, choose **Use COS Apps instead** in step 3, and install it.
  The four old scripts then step aside, and you can remove them. Your favourites, history
  and balances stay.

**If you have version 0.2:** after the update, your profiles say "Needs a quick
update". Press **Update** next to each one. In the window that opens, press **Install**
next to COS Collector, and then **Update** on the page from Tampermonkey. You do this
once for each profile. Until then, the old collector keeps scanning.

Nothing else has to change. Your accounts, your settings and your separate apps stay as
they are.

## Remove

1. On the setup page, open **Backups and settings**. Switch off **Start COS Local when
   I sign in to this computer**. Then press **Stop COS Local** at the end of the page.
2. Delete the program:
   - Windows: the folder `%LOCALAPPDATA%\Programs\cos-local`, and the COS Local
     folder in `%APPDATA%\Microsoft\Windows\Start Menu\Programs`.
   - Mac: the folder `~/Library/Application Support/cos-local`, and the COS Local
     app in Applications.
3. To delete your account data too, delete `%LOCALAPPDATA%\cos-multi-account`
   (Windows) or `~/Library/Application Support/cos-multi-account` (Mac). This
   cannot be undone.
4. In each browser profile, remove COS Apps and the collector in Tampermonkey.

## What it connects to

- Your browser profiles send what they find to COS Local on your own computer.
- If you connect a Gmail, COS Local reads the offers from the script you made in
  your own Google account.
- Once a day it asks GitHub whether a newer version is out. The request holds
  nothing about you or your accounts.
- If you switch on **Also keep copies in OneDrive**, COS Local writes one file a day into
  the OneDrive folder of this computer, and OneDrive uploads it. The file holds your
  account names, emails, trips, offers, gift card balances and favourites.
- The setup page and the dashboard load nothing from the internet. On the C1S page, the
  apps take their font from Google.

The Windows download includes Node.js, and the Mac installer downloads it from
nodejs.org. Both are unchanged. `SHA256SUMS.txt` in each release lists the
checksums of the files.

The fonts Plus Jakarta Sans and IBM Plex Mono come under the SIL Open Font License. Its
text is in the folder `setup/fonts` of the app.

This is a personal project. It is not made by or connected to Capital One.
