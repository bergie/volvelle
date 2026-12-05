/* Volvelle platform components — math extensions (the saturation pair).
 * SPDX-License-Identifier: EUPL-1.2
 *
 * C++ (MicroFlo) variant of the platform component set, docs/components.md
 * §2: math/Div and math/Mul — the web side grew these after the upstream
 * MicroFlo snapshot; the shared fbp-spec suites pin both variants.
 */
#ifndef VOLVELLE_COMPONENTS_MATH_H
#define VOLVELLE_COMPONENTS_MATH_H

#include "microflo/component.hpp"
#include "microflo/packet.hpp"

#include <limits.h>

namespace Volvelle {
namespace Components {

inline int32_t saturateInt64(long long v)
{
	if(v > INT_MAX) return INT_MAX;
	if(v < INT_MIN) return INT_MIN;
	return (int32_t)v;
}

const MicroFlo::PortMeta MulPorts[] = {
    { "b", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Latch },
    { "a", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "out", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta MulMeta = {
    "math/Mul", "Saturating 32-bit a * b",
    2, 1, MulPorts
};
class Mul : public TriggeredComponent<2> {
public:
	Mul() : TriggeredComponent<2>(MulMeta) {}
	virtual void onTrigger(Packet in, MicroFlo::PortId port) {
		(void)port;
		const Packet b = latched(0, Packet::makeInt(1));
		const int32_t bv = b.isInt() ? b.asInt() : 1;
		send(Packet::makeInt(saturateInt64((long long)in.asInt() * bv)),
		    outPortIndex("out"));
	}
};

const MicroFlo::PortMeta DivPorts[] = {
    { "b", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Latch },
    { "a", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "out", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta DivMeta = {
    "math/Div", "Saturating 32-bit truncating integer division",
    2, 2, DivPorts
};
class Div : public TriggeredComponent<2> {
public:
	Div() : TriggeredComponent<2>(DivMeta) {}
	virtual void onTrigger(Packet in, MicroFlo::PortId port) {
		(void)port;
		const Packet b = latched(0, Packet::makeInt(1));
		const int32_t bv = b.isInt() ? b.asInt() : 1;
		if(bv == 0) {
			send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "math/Div", "division by zero"),
			    outPortIndex("error"));
			return;
		}
		/* INT_MIN / -1 overflows: saturate */
		if(in.asInt() == INT_MIN && bv == -1) {
			send(Packet::makeInt(INT_MAX), outPortIndex("out"));
			return;
		}
		send(Packet::makeInt(in.asInt() / bv), outPortIndex("out"));
	}
};

} // namespace Components
} // namespace Volvelle

#endif
