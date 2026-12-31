# Licences and origins

XyraL Toolbox is under the MIT licence, see [LICENSE](LICENSE). These parts inside it are made by others. The same texts are in the app, under **Settings > Licences**.

| Part | Licence | Origin |
|---|---|---|
| Archivo font | OFL 1.1, see [licenses/archivo-OFL.txt](licenses/archivo-OFL.txt) | [Omnibus-Type/Archivo](https://github.com/Omnibus-Type/Archivo) |
| JetBrains Mono font | OFL 1.1, see [licenses/jetbrainsmono-OFL.txt](licenses/jetbrainsmono-OFL.txt) | [JetBrains/JetBrainsMono](https://github.com/JetBrains/JetBrainsMono) |
| Newtonsoft.Json | MIT, see [licenses/Newtonsoft.Json-MIT.txt](licenses/Newtonsoft.Json-MIT.txt) | [JamesNK/Newtonsoft.Json](https://github.com/JamesNK/Newtonsoft.Json) |
| Microsoft WebView2 | BSD, see [licenses/WebView2-BSD.txt](licenses/WebView2-BSD.txt) | [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/) |
| `test/payloads-sample.json` | MIT, see [licenses/ps5-payloads-atlas-MIT.txt](licenses/ps5-payloads-atlas-MIT.txt) | [lucaszhongsj/ps5-payloads-atlas](https://github.com/lucaszhongsj/ps5-payloads-atlas) |

The MIT licence does not cover the game pictures and logos in `ui/img`. Grand Theft Auto belongs to Rockstar Games and Take-Two. Call of Duty and Black Ops belong to Activision.

`helper/` is a program of its own, the payload that the app sends to the PS5. It is under GPL-3.0-or-later, see [helper/LICENSE](helper/LICENSE), because it is linked with the start-up code of the [ps5-payload-sdk](https://github.com/ps5-payload-dev/sdk). The app carries the built file and talks to it over the network. Its full source is in that folder.

`play/` is a program of its own too: remote play. It is under AGPL-3.0 only, see [play/LICENSE](play/LICENSE), because it is made from [chiaki-ng](https://github.com/chiaki-ng/chiaki-ng) (AGPL-3.0), by way of [PS5Upload](https://github.com/phantomptr/ps5upload) (GPL-3.0). Parts come from [ps5-wake](https://github.com/iharosi/ps5-wake) (GPL-3.0) and [playactor](https://github.com/dhleong/playactor) (ISC, see [licenses/playactor-ISC.txt](licenses/playactor-ISC.txt)). Its Rust libraries and their licences are in [licenses/xyral-play-libraries.txt](licenses/xyral-play-libraries.txt). The app carries the built file, starts it by itself and talks to it over its input and output. Its full source is in that folder.

`themes/XyraL-Themes.elf.gz` is a program of its own too: XyraL Themes, the tool that draws themes on the PS5. It is a **modified version of [ZhiThemes](https://github.com/itsRealZhi/ZhiThemes) by Zhi**, under GPL-3.0, see [licenses/xyral-themes-GPL-3.0.txt](licenses/xyral-themes-GPL-3.0.txt). The app carries the built file, sends it to the PS5 and talks to it over the network. Its full source, and what we changed, is in [themes/source](themes/source). The `.ztheme` files in that folder are ours.

The payloads in the list are not part of this project. The app downloads each one from its own maker, and each has its own licence.

## Thanks

- [ps5-payload-dev](https://github.com/ps5-payload-dev): the file server, system log, shell and ELF loader the app works with
- [lazyboy6791](https://github.com/lazyboy6791): Home Screen Manager
- [itsPLK](https://github.com/itsPLK): the autoloaders and Payload Manager
- [lucaszhongsj](https://github.com/lucaszhongsj/ps5-payloads-atlas): the list of payload versions
