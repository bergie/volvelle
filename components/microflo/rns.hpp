/* Volvelle platform components — rns group (the mesh verbs).
 * SPDX-License-Identifier: EUPL-1.2
 *
 * C++ (MicroFlo) variant of the platform component set, docs/components.md
 * §5. rns/Announce emits the host destination's announce on trigger, or on
 * tick when the jittered interval has elapsed — mirroring the NoFlo
 * variant's semantics (components/rns/Announce.js). The Reticulum
 * instance itself lives in the host behind the VolvelleRns seam
 * (volvelle_env.h); when the host boots without RNS, announces fail with
 * an error envelope and the app degrades per docs/app.md §7.5.
 */
#ifndef VOLVELLE_COMPONENTS_RNS_H
#define VOLVELLE_COMPONENTS_RNS_H

#include "microflo/component.hpp"
#include "microflo/packet.hpp"
#include "volvelle_env.h"

#include <stdio.h>
#include <stdlib.h>

namespace Volvelle {
namespace Components {

// The host service destination aspect (docs/components.md rns/Announce).
const char DEFAULT_ASPECT[] = "fbp.runtime";

const MicroFlo::PortMeta AnnouncePorts[] = {
    { "aspect", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "nodeName", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "interval", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Latch },
    { "trigger", MicroFlo::WireType::Bang, MicroFlo::PortDisposition::Trigger },
    { "tick", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "announced", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta AnnounceMeta = {
    "rns/Announce",
    "Announces the host destination over RNS (side effects: network announce)",
    5, 2, AnnouncePorts
};
class Announce : public TriggeredComponent<5> {
public:
	Announce() : TriggeredComponent<5>(AnnounceMeta) {}

	virtual void onLatched(MicroFlo::PortId port, Packet in) {
		(void)port;
		(void)in;
	}

	virtual void onTrigger(Packet in, MicroFlo::PortId port) {
		if (port == 3) { // trigger
			announceNow();
			return;
		}
		if (port == 4) { // tick (unix seconds from clock/Tick)
			if (!in.isInt()) {
				return;
			}
			const Packet iv = latched(2, Packet());
			if (!iv.isInt() || iv.asInt() <= 0) {
				return; // no interval latched: tick is inert
			}
			// jittered interval: ±10% around the configured period
			const long period = (long)((double)iv.asInt() * (0.9 + 0.2 * ((double)rand() / (double)RAND_MAX)));
			if ((long)in.asInt() - lastAnnounced_ < period) {
				return;
			}
			announceNow();
		}
	}

private:
	void announceNow() {
		const VolvelleEnv *env = volvelle_env();
		if (!env || !env->rns || !env->rns->announce) {
			send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "rns/Announce",
			     "host booted without Reticulum"), outPortIndex("error"));
			return;
		}
		const Packet aspect = latched(0, Packet::makeStr(DEFAULT_ASPECT));
		const Packet nodeName = latched(1, Packet::makeStr(""));
		if (!aspect.isStr() || aspect.strLength() == 0) {
			send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "rns/Announce",
			     "aspect must be a non-empty string"), outPortIndex("error"));
			return;
		}
		char a[64];
		snprintf(a, sizeof a, "%.*s", (int)aspect.strLength(), aspect.asStr());
		char node[64];
		if (nodeName.isStr() && nodeName.strLength() > 0) {
			snprintf(node, sizeof node, "%.*s", (int)nodeName.strLength(), nodeName.asStr());
		} else {
			node[0] = '\0';
		}
		const long long now = env->rns->announce(env->rns->ud, a, node);
		if (now < 0) {
			send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "rns/Announce",
			     "announce failed"), outPortIndex("error"));
			return;
		}
		lastAnnounced_ = (long)now;
		send(Packet::makeInt((int32_t)now), outPortIndex("announced"));
	}

	long lastAnnounced_ = 0;
};

} // namespace Components
} // namespace Volvelle

#endif // VOLVELLE_COMPONENTS_RNS_H
