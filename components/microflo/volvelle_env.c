/* Volvelle platform components — host environment binding.
 * SPDX-License-Identifier: EUPL-1.2
 */
#include "volvelle_env.h"

static const VolvelleEnv *volvelleEnv_;

void volvelle_set_env(const VolvelleEnv *env)
{
	volvelleEnv_ = env;
}

const VolvelleEnv *volvelle_env(void)
{
	return volvelleEnv_;
}
