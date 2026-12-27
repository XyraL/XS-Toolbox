<h1 align="center">XyraL Toolbox</h1>

<p align="center">One Windows app for your jailbroken <strong>PS5</strong>. Send payloads and mod menus, keep them updated, manage files and saves, and change your home screen pictures.</p>

<p align="center">
  <a href="https://github.com/XyraL/XS-Toolbox/releases"><img src="https://img.shields.io/github/v/release/XyraL/XS-Toolbox?include_prereleases&style=flat-square&color=ff5fa8&label=release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-55dcff?style=flat-square" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/PS5%20firmware-14.40%20tested-ff9a4d?style=flat-square" alt="Tested on PS5 firmware 14.40">
  <img src="https://img.shields.io/badge/status-beta-ffd23f?style=flat-square" alt="Beta">
  <img src="https://img.shields.io/badge/licence-MIT-30d158?style=flat-square" alt="MIT licence">
  <a href="https://discord.gg/XRURAw4TM2"><img src="https://img.shields.io/badge/support-discord-5865F2?style=flat-square" alt="Support on Discord"></a>
</p>

<p align="center">
  <a href="https://github.com/XyraL/XS-Toolbox/releases">Download</a> &nbsp;·&nbsp;
  <a href="#get-started">Get started</a> &nbsp;·&nbsp;
  <a href="#whats-in-it">What's in it</a> &nbsp;·&nbsp;
  <a href="#problems">Problems</a> &nbsp;·&nbsp;
  <a href="https://discord.gg/XRURAw4TM2">Discord</a>
</p>

![The Home tab with GTA 6 running and a button to send its menu](docs/home.jpg)

> [!NOTE]
> **This is a beta, and it's still growing.** It works on firmware 14.40, but it has only been used with one PS5 so far. Other firmware should work if it has an ELF loader, but nobody has tried it yet. New features and fixes come often, and the app tells you when there is a new version. Found a bug or miss something? [Tell us](https://github.com/XyraL/XS-Toolbox/issues) or say it on [Discord](https://discord.gg/XRURAw4TM2).

## What you need

- A Windows 10 or 11 PC on the same network as the PS5
- A jailbroken PS5 with an **ELF loader on port 9021**

The app is one file and nothing gets installed on your PC. It uses Microsoft's WebView2, which Windows 11 has built in. If your PC doesn't have it, the app links you to Microsoft's download.

## Get started

1. Download `XyraL-Toolbox.exe` from [Releases](https://github.com/XyraL/XS-Toolbox/releases) and open it. Windows may warn you, because the app isn't signed. Choose **More info**, then **Run anyway**.
2. Jailbreak your PS5 and start your ELF loader.
3. Press **Find my PS5**, or type its IP. The IP is on the PS5 under **Settings > Network > Connection Status > View Connection Status**.
4. On **Home**, press **Start** next to **File server**. Files, Games and Looks need it.

Payloads stay loaded until the PS5 restarts, so do step 4 again after each jailbreak. You can also make a setup in the **Send** tab that starts everything with one click.

## What's in it

| Tab | What it does |
|---|---|
| **Home** | Shows if your PS5 is on, which game is running, and what to do next |
| **Mod menus** | The XyraLScripts menus for GTA 6 and Black Ops II. Checks your firmware and game version first, and can send the GTA 6 menu when the game starts. |
| **Payloads** | 39 picked payloads and the community list, from their makers' own pages. One click downloads, updates or sends them. |
| **Send** | Drop any `.elf` or `.bin` and send it. Setups send several in a row. |
| **Files** | Browse the PS5, copy files both ways, edit text files, rename and delete |
| **Games** | Your installed games with their versions, and copies of their saves on your PC |
| **Looks** | Make a 4K background or an icon and send it over for [Home Screen Manager](https://github.com/lazyboy6791/PS5HomeScreenManager) |
| **Logs** | The live system log, and what our menu logs mean in plain words |
| **Tools** | A shell on the PS5, the control pages of other payloads, and a file checker |
| **Settings** | Colours, background, ports and protection |

![The Mod menus tab](docs/menus.jpg)
![The Payloads tab](docs/payloads.jpg)
![The Looks tab](docs/looks.jpg)

## Good to know

- **Files is careful by default.** You can only change things in `/data`, on USB and on extended storage. The rest is look and copy only, unless you turn that off in Settings.
- **Saves stay locked to your console.** A copy only works on the same PS5 with the same user. Before a save is put back, the one on the PS5 is copied to your PC first.
- **Downloads are checked** against the fingerprint their maker published, when there is one.
- **Nothing about you or your PS5 is sent to anyone.** The app only talks to your PS5 and to the sites it downloads from.
- **Offline is safer.** Modding online can get your account or console banned.

## Problems

| What you see | What to do |
|---|---|
| It can't find your PS5 | Check that the PC and PS5 are on the same network, then type the IP yourself |
| It finds the PS5, but sending fails | Start your ELF loader again. If yours uses another port, change it in **Settings**. |
| Files, Games or Looks ask for the file server | Press **Start the file server**. If you use the one from etaHEN, set the file server port to `1337` in **Settings**. |
| Windows or your antivirus blocks the app | It's new and not signed. You can compare its fingerprint with the one on the release page, or build it yourself. |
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

## Credits

- **[ps5-payload-dev](https://github.com/ps5-payload-dev)** for the file server, system log, shell and ELF loader the app works with
- **[lazyboy6791](https://github.com/lazyboy6791)** for Home Screen Manager
- **[lucaszhongsj](https://github.com/lucaszhongsj/ps5-payloads-atlas)** for the list of payload versions
- **Everyone whose payload is in the list.** Each one links to its own project.
- **XyraLScripts** for the app

## License

[MIT](LICENSE). Fonts, libraries and pictures have their own terms, see [NOTICE.md](NOTICE.md).

For consoles you own. Not affiliated with Sony, Rockstar Games, Take-Two or Activision.
