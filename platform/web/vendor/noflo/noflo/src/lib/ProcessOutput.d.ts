export default class ProcessOutput {
    /**
     * @param {import("./Ports.js").OutPorts} ports - Component outports
     * @param {import("./ProcessContext.js").default} context - Processing context
     */
    constructor(ports: import("./Ports.js").OutPorts, context: import("./ProcessContext.js").default);
    ports: import("./Ports.js").OutPorts;
    context: import("./ProcessContext.js").default;
    nodeInstance: import("./Component.js").Component;
    result: {
        [x: string]: any;
    };
    scope: string;
    /**
     * @param {Error|Error[]} err
     * @returns {void}
     */
    error(err: Error | Error[]): void;
    /**
     * @param {string} port - Port to send to
     * @param {IP|any} packet - IP or data to send
     * @returns {Promise<void>|void} Resolves when the packet has been
     *   admitted by the receiving edge per its high-water mark. Fire-and-
     *   forget compatible: callers may ignore the Promise.
     */
    sendIP(port: string, packet: IP | any): Promise<void> | void;
    /**
     * @param {Error|Array<Error>|Object<string, any>} outputMap
     * @returns {Promise<void>|void} Resolves when all sent packets have
     *   been admitted by their edges per the high-water marks. Callers may
     *   await it for backpressure; fire-and-forget use stays safe (send
     *   errors escalate through the socket error path).
     */
    send(outputMap: Error | Array<Error> | {
        [x: string]: any;
    }): Promise<void> | void;
    /**
     * @param {Error|Array<Error>|Object<string, any>|any} outputMap
     * @returns {Promise<void>|void} Resolves when sent packets have been
     *   admitted and the activation has been marked done
     */
    sendDone(outputMap: Error | Array<Error> | {
        [x: string]: any;
    } | any): Promise<void> | void;
    /**
     * @param {Error|Array<Error>} [error]
     */
    done(error?: Error | Array<Error>): void;
}
import IP from "./IP.js";
