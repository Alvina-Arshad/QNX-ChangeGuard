# Build the ChangeGuard demonstration services with the QNX SDP 8.0 toolchain.
#   source ~/qnx800/qnxsdp-env.sh
#   make                    # x86_64 target (QEMU / VMware / VirtualBox)
#   make PLATFORM=aarch64le # Raspberry Pi / arm64 targets
# Output: build/<platform>/{cg_logger,cg_sensor,cg_processor,cg_alert,cg_display,cg_ts}

PLATFORM ?= x86_64
CC       := qcc
CFLAGS   := -Vgcc_nto$(PLATFORM) -O2 -Wall -Wextra -std=gnu11
LDLIBS   := -lm
OUT      := build/$(PLATFORM)
SERVICES := cg_logger cg_sensor cg_processor cg_alert cg_display

all: $(addprefix $(OUT)/,$(SERVICES) cg_ts)

$(OUT):
	mkdir -p $@

$(OUT)/cg_node: cg_node.c | $(OUT)
	$(CC) $(CFLAGS) -o $@ $< $(LDLIBS)

# One implementation, five distinct executables so slmctl output maps to components.
$(addprefix $(OUT)/,$(SERVICES)): $(OUT)/cg_node
	cp $< $@

$(OUT)/cg_ts: cg_ts.c | $(OUT)
	$(CC) $(CFLAGS) -o $@ $<

clean:
	rm -rf build

.PHONY: all clean
