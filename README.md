# COS Local

A dashboard for your Capital One Shopping accounts that runs on your own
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

COS Local installs itself and opens its setup page in your browser. The setup
page shows the rest. You can then delete the zip and the folder. To open COS
Local later, use **COS Local Dashboard** in the Start Menu.

## Install on a Mac

1. Open the **Terminal** app (press Cmd+Space, type Terminal, press Return).
2. Paste this line and press Return:

   ```
   curl -fsSL https://github.com/hdan00/cos-local-download/releases/latest/download/install-mac.sh | bash
   ```

It does not ask for a password. COS Local installs itself and opens its setup
page in your browser. macOS may say "Background Items Added": that is COS Local
starting when you sign in, which you can switch off on the setup page. To open
COS Local later, use the **COS Local** app in your Applications folder.

## Update

The setup page tells you when a newer version is out. Do the install steps
again. Your accounts and settings stay.

## Remove

1. On the setup page, switch off **Start COS Local when I sign in**. Then, under
   Your data, click **Stop COS Local**.
2. Delete the program:
   - Windows: the folder `%LOCALAPPDATA%\Programs\cos-local`, and the COS Local
     folder in `%APPDATA%\Microsoft\Windows\Start Menu\Programs`.
   - Mac: the folder `~/Library/Application Support/cos-local`, and the COS Local
     app in Applications.
3. To delete your account data too, delete `%LOCALAPPDATA%\cos-multi-account`
   (Windows) or `~/Library/Application Support/cos-multi-account` (Mac). This
   cannot be undone.
4. In each browser profile, remove the collector in Tampermonkey.

## What it connects to

- Your browser profiles send what they find to COS Local on your own computer.
- If you connect a Gmail, COS Local reads the offers from the script you made in
  your own Google account.
- Once a day it asks GitHub whether a newer version is out. The request holds
  nothing about you or your accounts.

The Windows download includes Node.js, and the Mac installer downloads it from
nodejs.org. Both are unchanged. `SHA256SUMS.txt` in each release lists the
checksums of the files.

This is a personal project. It is not made by or connected to Capital One.
