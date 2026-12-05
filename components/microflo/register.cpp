/* Volvelle platform components — registration for the MicroFlo variant.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Registers the volvelle-owned groups into a component registry, on top of
 * the upstream pure set (MicroFlo's registerPureComponents: flow, logic,
 * math, msg, format). Component ids and port contracts match the NoFlo
 * variant (platform/web/noflo/components) per docs/components.md §1; both
 * variants are pinned by the shared fbp-spec suites.
 */
#include "microflo/component.hpp"
#include "storage.hpp"
#include "clock.hpp"
#include "mailbox.hpp"
#include "rns.hpp"
#include "rrcp.hpp"
#include "rrcp_sync.hpp"
#include "math_ext.hpp"

#include "components/components.hpp"

bool registerVolvelleComponents(ComponentRegistry &registry)
{
	if (!registerPureComponents(registry)) {
		return false;
	}
	const bool ok = registry.add(&Volvelle::Components::WriteKVMeta, []() -> Component * {
		                       return new Volvelle::Components::WriteKV();
	                       })
	    && registry.add(&Volvelle::Components::ReadKVMeta, []() -> Component * {
		           return new Volvelle::Components::ReadKV();
	           })
	    && registry.add(&Volvelle::Components::DeleteKVMeta, []() -> Component * {
		           return new Volvelle::Components::DeleteKV();
	           })
	    && registry.add(&Volvelle::Components::TickMeta, []() -> Component * {
		           return new Volvelle::Components::Tick();
	           })
	    && registry.add(&Volvelle::Components::ReadTimeMeta, []() -> Component * {
		           return new Volvelle::Components::ReadTime();
	           })
    && registry.add(&Volvelle::Components::WatchMeta, []() -> Component * {
		           return new Volvelle::Components::Watch();
	           })
    && registry.add(&Volvelle::Components::PublishMeta, []() -> Component * {
		           return new Volvelle::Components::Publish();
	           })
    && registry.add(&Volvelle::Components::AnnounceMeta, []() -> Component * {
		           return new Volvelle::Components::Announce();
	           })
    && registry.add(&Volvelle::Components::EnqueueMeta, []() -> Component * {
		           return new Volvelle::Components::Enqueue();
	           })
    && registry.add(&Volvelle::Components::ReceiveMeta, []() -> Component * {
		           return new Volvelle::Components::Receive();
	           })
    && registry.add(&Volvelle::Components::DrainMeta, []() -> Component * {
		           return new Volvelle::Components::Drain();
	           })
    && registry.add(&Volvelle::Components::MulMeta, []() -> Component * {
		           return new Volvelle::Components::Mul();
	           })
    && registry.add(&Volvelle::Components::DivMeta, []() -> Component * {
		           return new Volvelle::Components::Div();
	           })
    && registry.add(&Volvelle::Components::ScanTreeMeta, []() -> Component * {
		           return new Volvelle::Components::ScanTree();
	           })
    && registry.add(&Volvelle::Components::ApplyDeltaMeta, []() -> Component * {
		           return new Volvelle::Components::ApplyDelta();
	           });
	return ok;
}
