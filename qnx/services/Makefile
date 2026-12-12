# Build the ChangeGuard demonstration services with the QNX SDP 8.0 toolchain.
#   source ~/qnx800/qnxsdp-env.sh
#   make                    # x86_64 target (QEMU / VMware / VirtualBox)
#   make PLATFORM=aarch64le # Raspberry Pi / arm64 targets
# Output: build/<platform>/{cg_logger,cg_sensor,cg_processor,cg_alert,cg_display,  (baseline/updated.xml)
#                          cg_hub,cg_sess_a,cg_sess_b,cg_sess_stl,cg_stl_a,cg_stl_sess,cg_control,  (mixed.xml)
#                          cg_rb_bus,cg_rb_motion,cg_rb_safety,cg_rb_vision,cg_rb_planner,cg_rb_gripper,
#                          cg_rb_hmi,cg_rb_telemetry,  (holdout.xml)
#                          cg_ts}

PLATFORM ?= x86_64
CC       := qcc
CFLAGS   := -Vgcc_nto$(PLATFORM) -O2 -Wall -Wextra -std=gnu11
LDLIBS   := -lm
OUT      := build/$(PLATFORM)
SERVICES := cg_logger cg_sensor cg_processor cg_alert cg_display \
            cg_hub cg_sess_a cg_sess_b cg_sess_stl cg_stl_a cg_stl_sess cg_control \
            cg_rb_bus cg_rb_motion cg_rb_safety cg_rb_vision cg_rb_planner cg_rb_gripper cg_rb_hmi cg_rb_telemetry

all: $(addprefix $(OUT)/,$(SERVICES) cg_ts)

$(OUT):
	mkdir -p $@

$(OUT)/cg_node: cg_node.c | $(OUT)
	$(CC) $(CFLAGS) -o $@ $< $(LDLIBS)

# One implementation, one executable per component name, so slmctl and pidin output map to components.
$(addprefix $(OUT)/,$(SERVICES)): $(OUT)/cg_node
	cp $< $@

$(OUT)/cg_ts: cg_ts.c | $(OUT)
	$(CC) $(CFLAGS) -o $@ $<

clean:
	rm -rf build

.PHONY: all clean
