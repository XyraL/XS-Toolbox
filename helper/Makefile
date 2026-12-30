# make            builds xyral-helper.elf for the PS5 (needs the ps5-payload-sdk)
# make pc         builds the same code for this PC, for the tests
PS5_PAYLOAD_SDK ?= /opt/ps5-payload-sdk
COMMON := src/main.c src/files.c src/unzip.c src/inflate.c src/sha256.c src/fan.c src/text.c src/saves.c src/page.c
PAGE := page/index.html page/page.js page/page.css page/Archivo.woff2 page/logo.svg page/icon0.png
WARN := -std=gnu11 -Wall -Wextra -Wshadow -Werror
OUT ?= .
# Tied in, as PS5Upload and linkdev do: some PS5s do not let a payload open these two later on.
LIBS := -Wl,--no-as-needed -lSceUserService -lSceRegMgr -lSceSystemService -lSceAppInstUtil -lkernel_sys

xyral-helper.elf: $(COMMON) src/sys_ps5.c src/helper.h $(PAGE)
	$(PS5_PAYLOAD_SDK)/bin/prospero-clang $(WARN) -O2 -o $(OUT)/$@ $(COMMON) src/sys_ps5.c $(LIBS)
	$(PS5_PAYLOAD_SDK)/bin/prospero-strip $(OUT)/$@

pc: $(COMMON) src/sys_pc.c src/helper.h $(PAGE)
	clang-18 $(WARN) -O2 -g $(FLAGS) -o $(OUT)/helper-pc$(TAG) $(COMMON) src/sys_pc.c -lpthread
