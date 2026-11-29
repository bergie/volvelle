/**
 * @typedef CreateNetworkOptions
 * @property {boolean} [delay] - Whether the Network should be started later
 */
/**
 * @typedef { CreateNetworkOptions & import("./Network.js").NetworkOptions} NetworkOptions
 */
/**
 * @param {import("@noflo/graph").GraphModel} graphInstance - Graph definition to build a Network for
 * @param {NetworkOptions} [options] - Network options
 * @returns {Promise<Network>}
 */
export function createNetwork(graphInstance: import("@noflo/graph").GraphModel, options?: NetworkOptions): Promise<Network>;
export { ComponentLoader } from "./ComponentLoader.js";
export { Network } from "./Network.js";
export { Component } from "./Component.js";
export { default as InPort } from "./InPort.js";
export { default as OutPort } from "./OutPort.js";
export { default as IP } from "./IP.js";
export { asPromise } from "./AsPromise.js";
declare namespace _default {
    export { GraphModel };
    export { importFbpJson };
    export { exportFbpJson };
    export { ComponentLoader };
    export { Component };
    export { StubComponent };
    export { StubNotImplementedError };
    export { InPorts };
    export { OutPorts };
    export { InPort };
    export { OutPort };
    export { internalSocket };
    export { IP };
    export { createNetwork };
    export { asPromise };
}
export default _default;
export type CreateNetworkOptions = {
    /**
     * - Whether the Network should be started later
     */
    delay?: boolean;
};
export type NetworkOptions = CreateNetworkOptions & import("./Network.js").NetworkOptions;
import { Network } from "./Network.js";
import { EVENT_TYPE } from "./Flowtrace.js";
import { Flowtrace } from "./Flowtrace.js";
import { LIFECYCLE_CODE } from "./Flowtrace.js";
import { StubComponent } from "../components/StubComponent.js";
import { StubNotImplementedError } from "../components/StubComponent.js";
import * as internalSocket from "./InternalSocket.js";
import { GraphModel } from "../../graph/src/index.js";
import { importFbpJson } from "../../graph/src/index.js";
import { exportFbpJson } from "../../graph/src/index.js";
import { ComponentLoader } from "./ComponentLoader.js";
import { Component } from "./Component.js";
import { InPorts } from "./Ports.js";
import { OutPorts } from "./Ports.js";
import InPort from "./InPort.js";
import OutPort from "./OutPort.js";
import IP from "./IP.js";
import { asPromise } from "./AsPromise.js";
export { EVENT_TYPE, Flowtrace, LIFECYCLE_CODE, StubComponent, StubNotImplementedError, internalSocket };
export { exportFbpJson, GraphModel, importFbpJson } from "../../graph/src/index.js";
export { applyPortMetadata, PORT_BEHAVIOR_KEYS } from "./PortMetadata.js";
export { InPorts, OutPorts } from "./Ports.js";
