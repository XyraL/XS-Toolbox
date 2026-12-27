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

The payloads in the list are not part of this project. The app downloads each one from its own maker, and each has its own licence.
