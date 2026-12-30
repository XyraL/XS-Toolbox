# Source of XyraL Themes

`../XyraL-Themes.elf.gz` is XyraL Themes 0.1-test2, a **modified version of [ZhiThemes](https://github.com/itsRealZhi/ZhiThemes) by Zhi**, under GPL-3.0. This folder has everything it is built from.

- `XyraL-Themes-source.tar.xz`: the full source with our changes. Only the pictures of Zhi's documentation are left out. Zhi's `LICENSE`, `NOTICE` and `CREDITS.md` are inside
- `xyral-changes.patch`: only our changes, on top of ZhiThemes at commit `dbcb1ab5302caef0c8b5bd87b7c59aa20f44d57f`
- `build.sh`: how we build it

What we changed, in December 2026:

- It knows firmware 14.00 to 14.42
- On 14.00 and newer it reads the code of the home screen first, and stops when the PS5 hides it (`home_code.cpp`)
- It does not look for updates by itself, because Zhi's updates end at firmware 13.60
- Our name next to "ZhiThemes by Zhi". Please send problems with this version [to us](https://github.com/XyraL/XS-Toolbox/issues) and not to Zhi

The way around memory that cannot be written and run at once is an idea from [KacperFR's port for 14.23](https://github.com/KacperFR/ZhiThemes-14xx).
