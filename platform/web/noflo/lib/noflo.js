// SPDX-License-Identifier: EUPL-1.2
// Re-export of the vendored NoFlo 2.x core so components can import a stable
// relative path that works identically in the browser and under Node.

export {
	Component,
	ComponentLoader,
	IP,
	internalSocket,
} from '../../vendor/noflo/noflo/src/lib/NoFlo.js'
