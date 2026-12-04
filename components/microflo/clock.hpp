/* Volvelle platform components — clock group.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Cooperative time source and wall-clock reader. This is the C++
 * (MicroFlo) variant of the platform component set, docs/components.md
 * §7. clock/Tick paces on the IO virtual clock (Network::runTick
 * broadcasts a tick packet to every component — no threads, no held OS
 * timer) and stamps its tick payload from the bound env clock; ReadTime
 * packages the adapter-formatted wall time.
 */
#ifndef VOLVELLE_COMPONENTS_CLOCK_H
#define VOLVELLE_COMPONENTS_CLOCK_H

#include "microflo/component.hpp"
#include "microflo/packet.hpp"
#include "volvelle_env.h"

namespace Volvelle {
namespace Components {

// CLOCK_UNSET (7): the ReadTime failure code when no valid time source is
// bound. Not part of the shared ErrorCode vocabulary (1..5) — it is a
// clock-domain code per docs/components.md §7.
const uint8_t CLOCK_UNSET = 7;

const MicroFlo::PortMeta TickPorts[] = {
    { "intervalMs", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Latch },
    { "enable", MicroFlo::WireType::Bool, MicroFlo::PortDisposition::Trigger },
    { "tick", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "pulse", MicroFlo::WireType::Bang, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta TickMeta = {
    "clock/Tick", "Cooperative timer firing tick and pulse every intervalMs when enable is true",
    2, 2, TickPorts
};
class Tick : public TriggeredComponent<2> {
public:
	Tick() : TriggeredComponent<2>(TickMeta) {}
	virtual void process(Packet in, MicroFlo::PortId port) {
		if (in.isTick()) {
			// The network's per-tick broadcast: fire when due, or arm the
			// pacing baseline on the first tick after (re-)enabling.
			if (!enabled_) {
				return;
			}
			const Packet iv = latched(0, Packet::makeInt(1000));
			// An explicitly latched interval clamps to >= 1 (web:
			// Math.max(1, intervalMs)); the never-latched default is 1000.
			const long interval = hasLatched(0)
			    ? (iv.isInt() && iv.asInt() >= 1 ? (long)iv.asInt() : 1)
			    : 1000;
			const long now = io->TimerCurrentMs();
			if (!running_) {
				running_ = true;
				lastEmitMs_ = now;
				return;
			}
			if (now - lastEmitMs_ >= interval) {
				lastEmitMs_ += interval; // drift-corrected
				if (lastEmitMs_ + interval < now) {
					lastEmitMs_ = now; // fell far behind: resync
				}
				fire();
			}
			return;
		}
		TriggeredComponent<2>::process(in, port);
	}
	virtual void onTrigger(Packet in, MicroFlo::PortId port) {
		if (port == 1) { // enable
			enabled_ = in.isBool() && in.asBool();
			if (enabled_) {
				running_ = false; // re-baseline; the next tick arms the timer
			}
		}
	}
private:
	void fire() {
		const VolvelleEnv *env = volvelle_env();
		long long ms = -1;
		if (env && env->clock && env->clock->unixMs) {
			ms = env->clock->unixMs(env->clock->ud);
		}
		if (ms >= 0) {
			send(Packet::makeInt((int32_t)(ms / 1000)), outPortIndex("tick"));
		}
		send(Packet::bang(), outPortIndex("pulse"));
	}
	bool enabled_ = false;
	bool running_ = false;
	long lastEmitMs_ = 0;
};

const MicroFlo::PortMeta ReadTimePorts[] = {
    { "trigger", MicroFlo::WireType::Bang, MicroFlo::PortDisposition::Trigger },
    { "unix", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "isoUtc", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Trigger },
    { "local", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta ReadTimeMeta = {
    "clock/ReadTime", "Emits wall time (unix seconds, ISO-8601 UTC, local ship time)",
    1, 4, ReadTimePorts
};
class ReadTime : public TriggeredComponent<1> {
public:
	ReadTime() : TriggeredComponent<1>(ReadTimeMeta) {}
	virtual void onTrigger(Packet in, MicroFlo::PortId port) {
		(void)in;
		(void)port;
		const VolvelleEnv *env = volvelle_env();
		if (!env || !env->clock || !env->clock->unixMs
		    || env->clock->unixMs(env->clock->ud) < 0) {
			send(Packet::makeError(CLOCK_UNSET, "clock/ReadTime", "no valid time source"),
			    outPortIndex("error"));
			return;
		}
		send(Packet::makeInt((int32_t)(env->clock->unixMs(env->clock->ud) / 1000)),
		    outPortIndex("unix"));
		char iso[32], local[24];
		if (env->clock->isoUtc && env->clock->isoUtc(env->clock->ud, iso, sizeof iso) == 0) {
			send(Packet::makeStr(iso), outPortIndex("isoUtc"));
		}
		if (env->clock->local && env->clock->local(env->clock->ud, local, sizeof local) == 0) {
			send(Packet::makeStr(local), outPortIndex("local"));
		}
	}
};

} // namespace Components
} // namespace Volvelle

#endif // VOLVELLE_COMPONENTS_CLOCK_H
