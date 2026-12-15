# NeutrinoPulse Studio — QNX SDP 8.0 Cross-Compilation Makefile
# Targets:
#   make ARCH=x86_64
#   make ARCH=aarch64le

ARCH ?= aarch64le

ifeq ($(ARCH),x86_64)
  QCC_FLAG = -Vgcc_ntox86_64
else ifeq ($(ARCH),aarch64le)
  QCC_FLAG = -Vgcc_ntoaarch64le
else
  $(error Unsupported ARCH=$(ARCH). Expected x86_64 or aarch64le)
endif

CC      = qcc
CFLAGS  = $(QCC_FLAG) -Wall -Wextra -O2 -g
LDFLAGS = $(QCC_FLAG)

all: build/neutrino_ipc_server build/neutrino_ipc_client

build:
	mkdir -p build

build/neutrino_ipc_server: src/neutrino_ipc_server.c | build
	$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

build/neutrino_ipc_client: src/neutrino_ipc_client.c | build
	$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

clean:
	rm -rf build

.PHONY: all clean
