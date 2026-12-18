# COS Local

One page for all your C1S accounts. It runs on your own computer, costs nothing, and
shows:

- the best offer for each store, and which of your accounts has it
- the gift cards you can get for your rewards
- the rewards that are on their way, and the day they pay out
- what is left on the gift cards you have

It works with one account too. Your account data stays on your computer.

How it gets the numbers: you use C1S in your browser as always. Small
scripts in that browser read the pages and send what they find to COS Local. One such
round through the pages is called a **scan**. If you use several accounts, each one is
signed in in its own **browser profile**. That is a separate Chrome, Edge or Brave with
its own sign-ins.

You need Windows 10 or 11, or a Mac with macOS 13.5 or newer, and Chrome, Edge
or Brave.

COS Local is free. If it helps you, you can leave a tip with
[PayPal](https://paypal.me/hdan00).

## Install on Windows

1. Download **COS-Local-(version)-win-x64.zip** from the
   [newest release](https://github.com/hdan00/cos-local-download/releases/latest). If the browser
   says it is not commonly downloaded, open the menu next to the download and
   choose Keep.
2. Right-click the zip file, choose **Properties**, tick **Unblock** and click OK.
   With this step Windows usually does not warn you later. If there is no **Unblock**,
   go on with step 3.
3. Right-click the zip file again and choose **Extract All**.
4. In the new folder, double-click **Start COS Local.bat**. If Windows shows
   "Windows protected your PC", click **More info**, then **Run anyway**. Windows shows
   this for every new program that has no paid signature, and COS Local has none.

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
profile that you use for C1S. The steps open in that profile's own
window, one at a time, with a picture of each click:

1. Add Tampermonkey. It is a free browser extension that runs small scripts on a website.
2. Switch on "Allow User Scripts" for it. Without this switch the browser runs no scripts.
3. Install two scripts. **COS Apps** reads your offers and rewards on the C1S
   page and shows them there in four small panels. **COS Collector** sends what
   they found to COS Local. The setup page sees by itself when both run.
4. Choose if this profile scans by itself every 6 hours, or only when you press **Scan now**.
   That button is on the setup page, and also behind the ◈ button that COS Collector puts at
   the left edge of the C1S page. If it scans by itself, one more step keeps
   the shopping tab awake.
5. Run the first scan. It takes about 5 to 10 minutes. The tab goes through a few pages
   by itself, and you see your own numbers come in.

Then do the same for your next profile. Press **Hide** next to a profile that you don't
use for C1S. It leaves the list, and you can show it again at any time.

The page **Email offers** adds the offers that C1S sends to your Gmail.
They are often better than the ones on the website. You can skip this.

## Two ways to have the apps

There are four apps. They show up as four round buttons on the C1S page:

- **Offer Sorter**: every offer in one list, the best ones first
- **Rewards Tracker**: every reward, when it pays out, and what changed
- **Redemption List**: the gift cards you can get, and which ones are back
- **Gift Card Wallet**: what is left on the gift cards you have

You can install them in two ways:

- **COS Apps** is the all-in-one: all four apps in one script. The setup page suggests it.
- **Separate apps** means one script for each app. Choose that if you have them already,
  or if you want only some of the apps. In step 3, press **Choose separate apps**.

Both update by themselves. Both use the same saved data in your browser, so you can
change from one to the other at any time and lose nothing.

**If a profile has both, COS Apps takes over, and no app runs twice.** You can then switch
off or delete the separate apps in Tampermonkey. Their names start with "C1S". Your data
stays.

## Update

The setup page tells you when a newer version of COS Local is out. Do the install steps
again. Your accounts and settings stay. The scripts in your browser update by themselves,
usually within a day.

## Your data is safe

The four apps keep your shopping trips, favorites, alerts and gift card balances inside
the browser. A browser can lose them, for example when somebody clears its data. So COS
Local keeps copies outside the browser. A new copy comes when something changed. COS Local
keeps the last copy of each day for 30 days, then the last one of each month for a year.
It also keeps the copies with the most trips, favorites, alerts or gift cards in them.

To bring a copy back, open the setup page in that profile. Open **Backups and settings**,
then **Saved copies**, and press **Restore**. What the profile has now is saved first, so
you can undo it.

The copies are on your computer. If you also want them in a second place, switch on
**Also keep copies in OneDrive** there.

## Questions people ask

**Can it see my passwords, or buy something?** No. The scripts read offers, rewards, gift
card balances and the email address of the account. They don't read passwords or the codes
of your gift cards. They never buy anything and never redeem rewards.

**Do I have to keep all my profiles open?** No. A profile scans only while a C1S
tab is open in it. The dashboard keeps the last numbers of every account and
says how old they are.

**What happens to the tab during a scan?** It goes through a few pages of C1S
by itself. So give it a tab of its own and browse in another one.

**What if the computer is asleep or switched off?** Nothing scans then. The scan that was
due starts once the computer is awake and the shopping tab is open.

**And after a restart?** COS Local starts by itself when you sign in to the computer. You
can switch that off under **Backups and settings**. The shopping tabs are yours to open.

**How do I know that an offer got better?** In the dashboard, an orange rate is the highest
one seen so far. Click a store to see how its rate changed over time. There you can also
press **Set an alert**: the dashboard then tells you when the rate reaches yours.

**Can other people see my dashboard?** Only people who use this computer. Nobody can open it
over the internet or from another device.

**Who made this?** One person, as a private project. It is not made by the company behind
C1S, not approved by it, and not connected to it.

**Something does not work?** Open the **Issues** tab at the top of this page and write what
you see. Everybody can read that, so leave out your names, emails and account numbers, and
call the shop C1S.

## What it connects to

- Your browser profiles send what they find to COS Local on your own computer.
- If you connect a Gmail, COS Local reads the offers from the script you made in
  your own Google account.
- Once a day it asks GitHub whether a newer version is out. The request holds
  nothing about you or your accounts.
- If you switch on **Also keep copies in OneDrive**, COS Local writes one file a day into
  the OneDrive folder of this computer, and OneDrive uploads it. The file holds your
  account names, emails, shopping trips, offers, gift card balances and favorites.
- The setup page and the dashboard load nothing from the internet. On the C1S
  page, the apps take their font from Google.

## Remove

1. On the setup page, open **Backups and settings**. Switch off **Start COS Local when
   I sign in to this computer**. Then press **Stop COS Local** at the end of the page.
2. Delete the program. To open one of these folders on Windows, press the Windows key and
   E, click into the address bar at the top, paste the line and press Enter. On a Mac,
   open Finder, press Cmd+Shift+G, paste the line and press Return.
   - Windows: the folder `%LOCALAPPDATA%\Programs\cos-local`, and the COS Local
     folder in `%APPDATA%\Microsoft\Windows\Start Menu\Programs`.
   - Mac: the folder `~/Library/Application Support/cos-local`, and the COS Local
     app in Applications.
3. To delete your account data too, delete `%LOCALAPPDATA%\cos-multi-account`
   (Windows) or `~/Library/Application Support/cos-multi-account` (Mac). This
   cannot be undone.
4. In each browser profile, remove COS Apps and the collector in Tampermonkey. If you have
   separate apps there, remove those too.
5. What the apps saved stays in the browser until you clear its data for C1S.
   That also signs you out there. If you had switched on the copies in OneDrive,
   the files stay in the folder `COS Local backups` of your OneDrive until you delete them.

## New in 0.4.0

- **Alerts.** Click a store on the dashboard and press **Set an alert**. Type the % or $ rate
  you want. When an offer reaches it, a line at the top of the dashboard says so. While the
  dashboard is open, your browser also shows a pop-up.
- **Favorites.** A star next to a store keeps its offers at the top of the lists. Gift cards
  have their own stars in **Redeemable gift cards**. Customize can bring in the favorites and
  alerts that you already set in the Offer Sorter, and the gift card favorites of the
  Redemption List.
- Customize can now put the **$ offers beside the % offers**, side by side.
- **Coming up** now shows every Deal of the Day that starts later. Before, it left some out.
- A store is marked **Deal of the Day** when one of your accounts has that deal, also when
  another account or an email has a better rate.
- **By Profile** now shows only the numbers of each account. To see the offers of one
  account, click its name on the left.
- A purchase that is still Pending more than 90 days after its payout day is now marked
  **Stuck**. It no longer counts in your totals, because it will most likely never pay.
- A scan now waits while the internet is down, and goes on when it is back. Before, the tab
  stopped on an error page.

## New in 0.3.5

- An account that you have not given a name now shows a short name on the dashboard: the
  first word of its browser profile's name, for example "Main". Before, it showed the whole
  email address. A name that you typed in the collector's panel stays as it is.

## New in 0.3.4

- COS Local is free. If it helps you, you can now leave a tip with PayPal: press the heart
  at the top of the dashboard, or **Leave a tip** at the bottom of the setup page. Both
  open PayPal in your browser.

## New in 0.3.3

- Your profiles now take turns to scan, so C1S does not get several scans at once. When two
  profiles are due at the same time, one waits until the other is done. The setup page
  says which profile is scanning now.
- You can change this under **Backups and settings** on the setup page, or under
  **Customize** on the dashboard. Off means that each profile scans on its own clock, as
  before.
- The **Coming up** box on the dashboard shows only the day and the stores. It no longer
  shows a rate, because a deal that starts later can be lower than the one you have now.

## New in 0.3.2

- Every screen now says what it is for: the dashboard, the setup page, the panel of the
  collector and the four apps. Each button says what it does when you point at it.
- An empty list says what to do to fill it.
- The dashboard is called COS Local now, as in the Start Menu. Before, it said "COS Multi-account".
- Step 3 of the setup says clearly what your choice is: COS Apps, the all-in-one, or one
  script for each app. It also says that COS Apps takes over if you have both, and that
  you can then switch off or delete the separate apps.
- The dashboard no longer loses your place in a long list when you make its window smaller.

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
  The four old scripts then step aside, and you can remove them. Your favorites, history
  and balances stay.

**If you have version 0.2:** after the update, your profiles say "Needs a quick
update". Press **Update** next to each one. In the window that opens, press **Update**
next to COS Collector, and then **Update** on the page from Tampermonkey. You do this
once for each profile. Until then, the old collector keeps scanning.

Nothing else has to change. Your accounts, your settings and your separate apps stay as
they are.

## What is inside

COS Local runs on Node.js, a free program that many apps use. The Windows download
includes it, and the Mac installer downloads it from nodejs.org. Both are unchanged. `SHA256SUMS.txt` in each release lists the
checksums of the files.

The fonts Plus Jakarta Sans and IBM Plex Mono come under the SIL Open Font License. Its
text is in the folder `setup/fonts` of the app.
