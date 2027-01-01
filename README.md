<h1 align="center">XyraL Toolbox: PS5 payload sender and jailbreak tool for PC</h1>

<p align="center">One Windows app for your jailbroken <strong>PS5</strong>. Remote play, payloads, mod menus, themes, files and saves.</p>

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

![The Home tab](docs/home.jpg)

Tested on firmware 14.40. Other firmware should work if it has an ELF loader.

## What you need

- Windows 10 or 11, on the same network as the PS5
- A jailbroken PS5 with an **ELF loader on port 9021**

## Get started

1. Download `XyraL-Toolbox.exe` from [Releases](https://github.com/XyraL/XS-Toolbox/releases) and open it. If Windows warns you, choose **More info**, then **Run anyway**. The app isn't signed.
2. Start the ELF loader on your PS5.
3. Press **Find my PS5** or type its IP address.
4. On **Home**, press **Start** next to **File server**. Files, Games and Themes need it.

Do step 4 again after each jailbreak.

## What's in it

| Tab | |
|---|---|
| **Home** | What's running, storage, temperatures, wake from rest mode. With the XyraL Helper also fan control, restart and power off |
| **Remote play** | Play your PS5 on your PC with a controller, keyboard or mouse |
| **Mod menus** | My menus for GTA 6, Ghost of Yotei, Black Ops II and III, and GTA 6 multiplayer, checked against your firmware and game version |
| **Community** | Uploads from [xyralscripts.dev](https://xyralscripts.dev/community), sent with one button |
| **Payloads** | Download, update and send payloads, and choose what starts after the jailbreak |
| **Send** | Send any `.elf` or `.bin`, or several in a row |
| **Files** | Copy both ways with pause and continue, edit, move, rename, delete, unzip |
| **Games** | Start and close games, install `.pkg` files, back up saves, [save slots](#save-slots) |
| **Captures** | Copy or delete your screenshots and clips |
| **Themes** | Change how the whole PS5 looks. See [Themes](#themes-for-the-ps5) |
| **Logs** | Live system log and menu logs |
| **Tools** | Live folder, crash catcher, temperatures, play time, shell, file checker, joining `.pkg` pieces |
| **Settings** | Colours, background, ports, [Discord status](#discord-status), [add-ons](docs/ADDONS.md) |

`Ctrl+K` finds any game, payload, menu or folder.

![Tools](docs/tools.jpg)
![Mod menus](docs/menus.jpg)
![Payloads](docs/payloads.jpg)
![Start-up list](docs/startup.jpg)
![Themes](docs/themes.jpg)
![Temperatures and play time](docs/health.jpg)

## Themes for the PS5

1. Open **Themes** and pick one.
2. Click anything on the picture to change it.
3. Press **Put it on the PS5**.

A restart brings the normal look back. **Save it as a file** makes a `.ztheme` to share, and ZhiThemes files work too. If the home screen crashes, press **Something went wrong?**.

## Remote play

1. Press **Remote play** and link your PS5 once. Without the XyraL Helper, get the code on the PS5 under **Settings > System > Remote Play > Link Device**.
2. Press **Play**.

`F11` is full screen, `F9` takes a picture. It works in your own network, on one device at a time, and the PS5 user needs an account ID.

## On the PS5 itself

Press **Open on the PS5** next to **XyraL Helper** on Home. You can then send menus, get community uploads and switch saves with your controller.

![The page on the PS5](docs/ps5page.jpg)

No PC? Put `xyral-ps5.elf` in your autoloader.

## Save slots

1. Close the game.
2. Press **Keep this save** and name it.
3. Press **Load** on the slot you want. Your current save is kept as a slot too.

Slots only work on the same PS5 with the same user.

## Discord status

Turn it on under **Settings > Discord status**. Discord and the Toolbox have to be open on the same PC, with the file server or shell running. If nothing shows, check **Settings > Activity Privacy** in Discord.

## Good to know

- You can only change files in `/data`, on USB and on extended storage, unless you turn that off in Settings.
- Save backups only work on the same PS5 with the same user.
- The app only talks to your PS5 and the sites it downloads from.
- Play offline. Modding online can get your account or console banned.

## Problems

| What you see | Fix |
|---|---|
| It can't find your PS5 | Same network? Then type the IP address yourself |
| Sending fails | Restart your ELF loader. If it uses another port, change it in **Settings** |
| It asks for the file server | Press **Start the file server**. For etaHEN's, set the port to `1337` in **Settings** |
| A package comes in pieces (`_0.pkg`, `_1.pkg`) | Put them in one folder and press **Join .pkg pieces** in Games. PS4 packages only |
| A `.pkg` install doesn't start | Allow the app in the Windows firewall for private networks |
| Windows or your antivirus blocks the app | It isn't signed. Compare the SHA-256 with the release page, or build it yourself |
| "Another PC started it" (XyraL Helper) | Press **Take over** on Home |
| Remote play is black | Video apps and some games block it. Go to the home screen. Still black? The payload Hush may be running |
| Remote play says another device is connected | Wait up to a minute |
| Remote play can't link | Turn on **Settings > System > Remote Play > Enable Remote Play** and type the code |
| A mod menu doesn't load | Open **Logs** and pick the menu |

Anything else: [open an issue](https://github.com/XyraL/XS-Toolbox/issues) with your firmware and what you saw.

## Building it yourself

You need the [.NET SDK](https://dotnet.microsoft.com/download).

```
dotnet build src -c Release -o out
```

Tests (Node.js):

```
npm install --no-save playwright
node test/engine.test.mjs out/XyraL-Toolbox.exe test-run
```

The [helper](helper) and [remote play](play) have their own builds.

## Credits

Remote play is made from [chiaki-ng](https://github.com/chiaki-ng/chiaki-ng) and [PS5Upload](https://github.com/phantomptr/ps5upload). Themes run on a modified [ZhiThemes](https://github.com/itsRealZhi/ZhiThemes) by Zhi. Everything else is in [NOTICE.md](NOTICE.md).

[MIT](LICENSE), except [helper](helper/LICENSE) (GPL-3.0), [remote play](play/LICENSE) (AGPL-3.0) and [the theme tool](licenses/xyral-themes-GPL-3.0.txt) (GPL-3.0). Not affiliated with Sony, Rockstar Games, Take-Two or Activision.
