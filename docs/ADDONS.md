# Add-ons

An add-on is one small `.xyral` file that brings a **theme**, a **list of payloads**, a **menu**, or all three to XyraL Toolbox.
Drag the file into the window, or use **Tools > Add-ons**.

You do not have to write one by hand:

- **Settings > Colours > Make your own** makes a theme. **Share it** saves it as a file.
- **Tools > Add-ons > Make an add-on** puts a theme and the projects you follow into one file.

## What it cannot do

An add-on is text. It holds words, colours, pictures and the names of GitHub projects, and never code. The app copies what it
knows and leaves out the rest. Payloads always come from the releases of the GitHub project, and the app asks before the first
download of each one.

XyraLScripts does not check add-ons. A payload gets full control of the PS5, so only add lists by people you trust.

## The file

It is JSON. This one has everything that is needed:

```json
{
  "xyral": 1,
  "id": "sams-list",
  "name": "Sam's list",
  "by": "Sam",
  "version": "1.0",
  "about": "What I send after every restart",
  "theme": { "a": "#ff3355", "b": "#ff9d5c", "ink": "#200812" },
  "payloads": [
    { "id": "ftpsrv", "name": "File server", "desc": "Opens the files of the PS5", "repo": "ps5-payload-dev/ftpsrv", "match": "ftpsrv*.elf", "port": 2121 }
  ]
}
```

| Field | What it is |
|---|---|
| `xyral` | Always `1` |
| `id` | Small letters, digits and `-`. Keep it the same in every version, so a new one replaces the old one |
| `name`, `by` | Shown everywhere. Needed |
| `version`, `about`, `link` | Not needed. Raise the version when you change something: people who added it from a link can then update |

**`theme`**: `a` and `b` are the two accent colours, and `ink` is the background. A colour that would be hard to read is made
lighter or darker by the app. `pic` can be a background picture as a `data:image/jpeg;base64,…` text of up to 2 MB, and `pos`
says which part of it to keep, such as `50% 30%`.

**`payloads`**, up to 100:

| Field | What it is |
|---|---|
| `id`, `name`, `repo` | Needed. `repo` is `name/project` on GitHub |
| `match` | Which file of the release to take, such as `tool-*.elf`. Without it, the first `.elf` |
| `desc` | One or two sentences |
| `port` | Where it answers when it runs. The app then says when it is ready |
| `panel` | The port of its web page, when it has one |
| `fw` | When it is only for one firmware, such as `14` |

**`menus`**, up to 30:

| Field | What it is |
|---|---|
| `id`, `name`, `short`, `mode`, `tagline`, `repo`, `steps` | Needed. `short` is the name of the game, and `steps` is a list of sentences |
| `titleId`, `firmware`, `gameVersion` | Needed. What you tested it with, such as `PPSA01547`, `14.40` and `01.003.001` |
| `when` | Needed. Send it with the game `open`, `closed`, or at its main `menu` |
| `warning`, `after`, `legal` | Longer texts |
| `contents`, `problems`, `credits` | Lists of pairs: `[["Self", "God mode, health"], ["World", "Weather"]]` |
| `controls` | Buttons and what they do: `[[["L1", "D-pad Up"], "Open the menu"]]` |
| `log` | Its log on the PS5, under `/data` |
| `art`, `logo`, `pos`, `accent` | Pictures like `pic` above, and a colour |

## Sharing it

Send the file, or put it on GitHub. With a link to the file on GitHub, the app can also look for newer versions.
