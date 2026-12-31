<h1 align="center">XyraL Toolbox: PS5 payload sender and jailbreak tool for PC</h1>

<p align="center">One Windows app for your jailbroken <strong>PS5</strong>. Play it on your PC, manage your payloads, send mod menus, copy files and saves, and see how your console is doing.</p>

<p align="center">
  <a href="https://github.com/XyraL/XS-Toolbox/releases"><img src="https://img.shields.io/github/v/release/XyraL/XS-Toolbox?style=flat-square&color=ff5fa8&label=release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-55dcff?style=flat-square" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/PS5%20firmware-14.40%20tested-ff9a4d?style=flat-square" alt="Tested on PS5 firmware 14.40">
  <img src="https://img.shields.io/badge/licence-MIT-30d158?style=flat-square" alt="MIT licence">
  <a href="https://discord.gg/XRURAw4TM2"><img src="https://img.shields.io/badge/support-discord-5865F2?style=flat-square" alt="Support on Discord"></a>
</p>

<p align="center">
  <a href="https://github.com/XyraL/XS-Toolbox/releases">Download</a> &nbsp;·&nbsp;
  <a href="https://xyralscripts.dev/xs-toolbox">Website</a> &nbsp;·&nbsp;
  <a href="#get-started">Get started</a> &nbsp;·&nbsp;
  <a href="#whats-in-it">What's in it</a> &nbsp;·&nbsp;
  <a href="#problems">Problems</a> &nbsp;·&nbsp;
  <a href="https://discord.gg/XRURAw4TM2">Discord</a>
</p>

![The Home tab with GTA 6 running and a button to send its menu](docs/home.jpg)

> [!NOTE]
> **Tested on firmware 14.40, on one PS5 so far.** Other firmware should work if it has an ELF loader, but nobody has told us yet. The app tells you when there is a new version. Found a bug or miss something? [Tell us](https://github.com/XyraL/XS-Toolbox/issues) or say it on [Discord](https://discord.gg/XRURAw4TM2).

## What you need

- A Windows 10 or 11 PC on the same network as the PS5
- A jailbroken PS5 with an **ELF loader on port 9021**

The app is one file and nothing gets installed on your PC. It uses Microsoft's WebView2, which Windows 11 has built in. If your PC doesn't have it, the app links you to Microsoft's download.

## Get started

1. Download `XyraL-Toolbox.exe` from [Releases](https://github.com/XyraL/XS-Toolbox/releases) and open it. Windows may warn you, because the app isn't signed. Choose **More info**, then **Run anyway**.
2. Jailbreak your PS5 and start your ELF loader.
3. Press **Find my PS5**, or type its IP. The IP is on the PS5 under **Settings > Network > Connection Status > View Connection Status**.
4. On **Home**, press **Start** next to **File server**. Files, Games and Themes need it.

Payloads stay loaded until the PS5 restarts, so do step 4 again after each jailbreak. You can also make a setup in the **Send** tab that starts everything with one click.

## What's in it

| Tab | What it does |
|---|---|
| **Home** | Shows if your PS5 is on, which game is running, storage and temperatures, what takes the room, and what to do next. Wakes the PS5 from rest mode once this PC is linked. With the XyraL Helper also the fan, restart, power off, and [XyraL on the PS5 itself](#on-the-ps5-itself) |
| **Remote play** | Your PS5's picture and sound in the app, with a controller, the keyboard or the mouse. Nothing else to install. See [Remote play](#remote-play) |
| **Mod menus** | The XyraLScripts menus for GTA 6, Ghost of Yotei, Black Ops II and Black Ops III. Checks your firmware and game version first, and can send the GTA 6 menu when the game starts. |
| **Community** | What members shared on [xyralscripts.dev](https://xyralscripts.dev/community) and XyraL approved. Search it, see if it fits your firmware and if it worked for others, then send or install it with one button |
| **Payloads** | 40 picked payloads and a public list, from their makers' own pages. One click downloads, updates or sends them. **On your PS5** shows the ones that stay on the console, with versions, updates and what runs now. **Start-up** changes what starts by itself after the jailbreak. |
| **Send** | Drop any `.elf` or `.bin` and send it. Setups send several in a row. |
| **Files** | Browse and search the PS5, copy files both ways with pause and continue, look at pictures, edit text files, move, rename and delete. With the XyraL Helper also copy between drives and unpack `.zip` files |
| **Games** | Your installed games with their versions and sizes. Start and close them, install `.pkg` files, also ones that come in pieces, with a check that they fit your game, and keep copies of saves on your PC, by hand or each time you close a game. With the XyraL Helper also [save slots](#save-slots) on the PS5 |
| **Captures** | Your screenshots and clips, sorted by day and game. Look at them big, copy them to your PC, or delete them from the PS5 |
| **Themes** | Change how the whole PS5 looks and see it first: colours, backgrounds, the game row, the frame, the top bar, text, menus, Settings and what a game page shows. See [Themes for the PS5](#themes-for-the-ps5). **Behind one game** makes a 4K background or an icon for [Home Screen Manager](https://github.com/lazyboy6791/PS5HomeScreenManager) |
| **Logs** | The live system log, and what our menu logs mean in plain words |
| **Tools** | Live folder, crash catcher, temperatures and play time, what takes the room, a shell, what is running, messages on the PS5's screen, the control pages of other payloads, a file checker, joining `.pkg` pieces, and moving the app to another PC |
| **Settings** | Colours, background, ports and protection |
| **Colours and add-ons for the app** | Give the app your colours and your picture. Share themes and payload lists as one small file, or add one by somebody else. See [how to write one](docs/ADDONS.md) |
| **Discord status** | Off by default. Your Discord profile then shows the game that runs on your PS5. See [Discord status](#discord-status) |

Press `Ctrl+K` anywhere to find a game, payload, menu or folder.

![The Tools page, with a card for each tool](docs/tools.jpg)
![Temperatures and play time](docs/health.jpg)
![The Mod menus tab](docs/menus.jpg)
![Making a theme](docs/theme.jpg)
![The payloads on the PS5, with their versions and updates](docs/payloads.jpg)
![The start-up list](docs/startup.jpg)
![The Themes tab](docs/themes.jpg)

## Themes for the PS5

1. Open **Themes** and pick one, or start from the PS5 look.
2. Change what you like. One click on a colour pair paints the whole PS5, and you can click anything on the picture to change it. The app keeps your own copy.
3. Press **Put it on the PS5**. The first time, the app also starts the theme tool there.

- Nothing on the PS5 is replaced. After a restart it has its own look again, until you start the theme tool.
- **Save it as a file** makes a `.ztheme` for your friends. Drop one on the window to open it. Themes made for ZhiThemes work too.
- **All settings** opens the tool's own editor, with everything it can do.
- **Firmware 14.40:** it works on ours. On 14.00 and newer the tool looks first, and stops without changing anything when the PS5 hides the code it needs.
- The PS5 shows 12 games in its row. With more than that, it fills up with games you have not played for long.
- If the home screen crashes, press **Something went wrong?**. The app fetches the log from the PS5 and says what happened.

The boot logo and sounds cannot be changed. The theme tool is XyraL Themes, a modified version of [ZhiThemes by Zhi](https://github.com/itsRealZhi/ZhiThemes).

## Remote play

1. Press **Remote play** and link this PC with your PS5. You do that once. With the XyraL Helper running, the app gets the code by itself. Without it, open **Settings > System > Remote Play > Link Device** on the PS5 and type the code.
2. Press **Play**. Use a controller on your PC, the keyboard, or the buttons on the screen.

`F11` fills the whole screen, `F9` takes a picture. It works in your own network, and only one device can play at a time. The user on the PS5 needs an account ID, as with Sony's own app. A cable to the PC or the PS5 makes the biggest difference if the picture stutters.

## On the PS5 itself

XyraL also has a page that opens in the PS5's own browser, so you can use it with your controller. Press **Open on the PS5** next to **XyraL Helper** on Home.

- **Mod menus:** download a menu and send it, or have it sent when the game starts
- **Community:** what fits your firmware, one button to download and send
- **Saves:** the save slots of every game
- **This PS5:** payloads on the console and on USB, storage and temperatures, and an icon for the home screen

![The page on the PS5, with the mod menus](docs/ps5page.jpg)

You can also use it without a PC: `xyral-ps5.elf` is the same payload for your autoloader or for any tool that sends payloads. It then only listens to the PS5 itself.

## Save slots

Keep several saves of one game on the PS5 and switch between them, in **Games** or on the PS5 itself.

1. Close the game. Resting in the background counts as running.
2. Press **Keep this save** and give it a name.
3. Later, press **Load** on the slot you want. The save that is there now becomes a slot of its own first.

- Slots only work on the same PS5 with the same user. You can't pass them on to somebody else.
- If a slot has a save file the PS5 does not have any more, save once in the same place in the game first. The app tells you which one.
- Nothing in the game's save folder is ever deleted.

## Discord status

Open **Settings > Discord status** and turn on **Show the game I play on my PS5**. You can hide the name of the game.

- Discord has to be open on the same PC, and so does the Toolbox.
- The app sees which game runs through the **file server** or the **shell**, so start one of them on **Home**.
- If nothing shows, look in Discord under **Settings > Activity Privacy** and allow sharing your activity.

## Good to know

- **Files is careful by default.** You can only change things in `/data`, on USB and on extended storage. The rest is look and copy only, unless you turn that off in Settings.
- **Saves stay locked to your console.** A copy only works on the same PS5 with the same user. Before a save is put back, the one on the PS5 is copied to your PC first.
- **Downloads are checked** against the fingerprint their maker published, when there is one.
- **Community uploads are made by members.** XyraL looks at each one before it goes online, but has not tried them all. It says so on the ones that were tried. The app only keeps a file when it is the one that was approved, and it never opens Windows programs for you.
- **Nothing about you or your PS5 is sent to anyone.** The app only talks to your PS5 and to the sites it downloads from. If you turn on Discord status, it also tells the Discord app on your PC which game runs.
- **Add-ons are never code**, only text, colours and pictures. XyraLScripts doesn't check them, so only add payload lists by people you trust.
- **Offline is safer.** Modding online can get your account or console banned.

## Problems

| What you see | What to do |
|---|---|
| It can't find your PS5 | Check that the PC and PS5 are on the same network, then type the IP yourself |
| It finds the PS5, but sending fails | Start your ELF loader again. If yours uses another port, change it in **Settings**. |
| Files, Games or Themes ask for the file server | Press **Start the file server**. If you use the one from etaHEN, set the file server port to `1337` in **Settings**. |
| A package comes in pieces (`_0.pkg`, `_1.pkg`, …) | Put all of them in one folder and keep their names. Press **Join .pkg pieces** in the Games tab and pick any of them. It shows what is missing, and installs or joins them. PS4 packages only. |
| A `.pkg` install doesn't start | Allow the app in the Windows firewall for private networks. Your jailbreak also has to be able to install packages. |
| Windows or your antivirus blocks the app | It's new and not signed. You can compare its fingerprint with the one on the release page, or build it yourself. |
| The XyraL Helper says another PC started it | Press **Take over** on Home. Each helper only listens to the PC that sent it. |
| Remote play is black | YouTube, other video apps and some games don't allow Remote Play, so the PS5 sends black while they are open. Press **Go to the home screen**. If that is black too, the payload Hush may be running. |
| Remote play says another device is connected | Only one can play at a time. After a session the PS5 needs up to a minute before it takes the next one. The app counts down. |
| Remote play can't link | Turn on **Settings > System > Remote Play > Enable Remote Play** on the PS5, then type the code yourself. |
| A mod menu doesn't load | Open **Logs** and pick the menu. It says what went wrong. |

Still stuck? [Open an issue](https://github.com/XyraL/XS-Toolbox/issues) with your firmware, what you pressed and what you saw.

## Building it yourself

You need the [.NET SDK](https://dotnet.microsoft.com/download) on Windows.

```
dotnet build src -c Release -o out
```

The tests run the app against a pretend PS5 on your own PC. They need Node.js and Playwright:

```
npm install --no-save playwright
node test/engine.test.mjs out/XyraL-Toolbox.exe test-run
```

The XyraL Helper, our own payload for the PS5, has its own build and tests in [helper](helper). Remote play is a program of its own, written in Rust, in [play](play).

## Credits

- **[ps5-payload-dev](https://github.com/ps5-payload-dev)** for the file server, system log, shell and ELF loader the app works with
- **[chiaki-ng](https://github.com/chiaki-ng/chiaki-ng)** and **[PS5Upload](https://github.com/phantomptr/ps5upload)**, which remote play is made from
- **[lazyboy6791](https://github.com/lazyboy6791)** for Home Screen Manager
- **[itsPLK](https://github.com/itsPLK)** for the autoloaders and Payload Manager, which start the payloads after a jailbreak
- **[lucaszhongsj](https://github.com/lucaszhongsj/ps5-payloads-atlas)** for the list of payload versions
- **Everyone whose payload is in the list.** Each one links to its own project.
- **XyraLScripts** for the app

## License

[MIT](LICENSE). The payload in [helper](helper) is a separate program under [GPL-3.0-or-later](helper/LICENSE), remote play in [play](play) is one under [AGPL-3.0](play/LICENSE), and the theme tool in [themes](themes) is one under [GPL-3.0](licenses/xyral-themes-GPL-3.0.txt). Fonts, libraries and pictures have their own terms, see [NOTICE.md](NOTICE.md).

For consoles you own. Not affiliated with Sony, Rockstar Games, Take-Two or Activision.
